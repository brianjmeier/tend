import { afterAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { RoleId } from "../../../../packages/protocol/src/index"
import * as sdk from "../../../../packages/tend/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { loadCode } from "./index"
import { realBuild } from "./real"

const SDK = { tend: sdk }
const never = new AbortController().signal
const folders: string[] = []

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-loader-"))
  folders.push(folder)
  await mkdir(join(folder, "code/toolkits"), { recursive: true })
  await mkdir(join(folder, "code/lib"), { recursive: true })
  return folder
}

const TOOL = `import { defineToolkit, done } from "tend"
import { says } from "../lib/says"

export default defineToolkit({
  id: "shelf",
  name: "Shelf",
  settings: [],
  secrets: [],
  tools: { count: { says, input: {}, onlyReads: true, call: async () => done("count", 0) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: { desk: [] },
  ended: async () => {},
})
`

const helper = (says: string): string => `export const says = ${JSON.stringify(says)}\n`

type Shelf = { readonly default: { readonly id: string; readonly tools: { readonly count: { readonly says: string } } }; readonly marker: unknown }

const built = async (build: ReturnType<typeof realBuild>, entry: string): Promise<Shelf> => {
  const answer = await build(entry.slice(0, entry.indexOf("/toolkits/")), [entry], never)
  if (answer.kind === "refused") throw new Error(answer.why)
  return answer.modules.get(entry) as Shelf
}

const filesIn = async (folder: string): Promise<readonly string[]> =>
  (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name).sort()

describe("the real build", () => {
  test("a changed helper reloads the tool that imports it, under the same id", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const build = realBuild(join(root, "builds"), SDK)
    const first = await built(build, entry)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts every item."))
    const second = await built(build, entry)
    expect([first.default.tools.count.says, second.default.id, second.default.tools.count.says]).toEqual(["Counts.", "shelf", "Counts every item."])
  })

  test("the tend a built tool imports is the daemon's own copy, so its values pass the daemon's checks", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, `${TOOL}export { defineToolkit as marker } from "tend"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry)
    expect(shelf.marker).toBe(sdk.defineToolkit)
  })

  test("tend is what the running program holds, not a file: a toolkit built in a folder with no path to packages/tend gets the values it is handed, and its output names no file of the SDK", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, `${TOOL}export { defineToolkit as marker } from "tend"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const held = { ...sdk, defineToolkit: (tool: unknown) => ({ ...(tool as object), heldBy: "the running program" }) }
    const shelf = await built(realBuild(join(root, "builds"), { tend: held }), entry)
    const outputs = (await readdir(join(root, "builds"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile())
    const texts = await Promise.all(outputs.map((one) => readFile(join(one.parentPath, one.name), "utf8")))
    expect([shelf.marker === held.defineToolkit, shelf.default]).toMatchObject([true, { heldBy: "the running program" }])
    expect(texts.filter((text) => text.includes("packages/tend") || text.includes(resolve(import.meta.dir, "../../../..")))).toEqual([])
  })

  test("a specifier under tend that the program does not hold is refused at the build, naming it", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, `${TOOL}export { garden } from "tend/testing"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const answer = await realBuild(join(root, "builds"), SDK)(join(root, "code"), [entry], never)
    expect(answer.kind === "refused" ? answer.why.includes("tend/testing") : answer.kind).toBe(true)
  })

  test("a tool in a folder of its own is built from its index.ts with the files beside it, and answered under that path", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf/index.ts")
    await mkdir(join(root, "code/toolkits/shelf"), { recursive: true })
    await writeFile(entry, TOOL.replace("../lib/says", "./says"))
    await writeFile(join(root, "code/toolkits/shelf/says.ts"), helper("Counts the folder's items."))
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry)
    expect([shelf.default.id, shelf.default.tools.count.says]).toEqual(["shelf", "Counts the folder's items."])
  })

  test("keeps only the last build's output", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, TOOL)
    const build = realBuild(join(root, "builds"), SDK)
    for (const says of ["One.", "Two.", "Three."]) {
      await writeFile(join(root, "code/lib/says.ts"), helper(says))
      await built(build, entry)
    }
    const left = await filesIn(join(root, "builds"))
    expect(left.length).toBe(1)
    expect(left[0]!.startsWith("shelf-")).toBe(true)
  })

  test("the output of a folder that is gone, and output left by a daemon before this one, is removed at the next build; a folder still there keeps its own", async () => {
    const root = await scratch()
    const folderOf = async (name: string): Promise<string> => {
      await mkdir(join(root, name, "toolkits"), { recursive: true })
      await mkdir(join(root, name, "lib"), { recursive: true })
      await writeFile(join(root, name, "toolkits", `${name}.ts`), TOOL)
      await writeFile(join(root, name, "lib/says.ts"), helper("Counts."))
      return join(root, name, "toolkits", `${name}.ts`)
    }
    const [first, second, kept] = [await folderOf("first"), await folderOf("second"), await folderOf("kept")]
    await mkdir(join(root, "builds/left"), { recursive: true })
    await writeFile(join(root, "builds/left/old-abc.js"), "export {}\n")
    const build = realBuild(join(root, "builds"), SDK)
    await built(build, kept)
    await built(build, first)
    const withFirst = await filesIn(join(root, "builds"))
    await rm(join(root, "first"), { recursive: true })
    await built(build, second)
    expect([withFirst, await filesIn(join(root, "builds"))]).toEqual([
      [expect.stringMatching(/^first-/), expect.stringMatching(/^kept-/)],
      [expect.stringMatching(/^kept-/), expect.stringMatching(/^second-/)],
    ])
  })

  test("a syntax error is refused naming the file it is in", async () => {
    const root = await scratch()
    const entry = join(root, "code/toolkits/shelf.ts")
    await writeFile(entry, TOOL)
    await writeFile(join(root, "code/lib/says.ts"), "export const says = ")
    const answer = await realBuild(join(root, "builds"), SDK)(join(root, "code"), [entry], never)
    expect(answer.kind === "refused" ? answer.why.includes("/code/lib/says.ts:") : answer.kind).toBe(true)
  })

  test("your folder written before parts and carries: the refusal names each file and what to write in it", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    await mkdir(join(root, "old/roles"), { recursive: true })
    await writeFile(join(root, "old/roles/counter.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], worksIn: { kind: "folder" } })\n`)
    await mkdir(join(root, "older/toolkits"), { recursive: true })
    await writeFile(join(root, "older/toolkits/lamp.ts"), `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, call: async () => done("lit", true) } }, listens: [], publishes: {}, base: false, supervises: null, ended: async () => {} })\n`)
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const loaded = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), join(root, "old"), join(root, "older")], [], stop.signal)
    stop.abort()
    if (loaded.kind === "refused") throw new Error("the shipped code did not load")
    const refused = loaded.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))
    expect(refused).toEqual([
      `${join(root, "old/roles/counter.ts")}: role "counter": carries must be a list of the toolkits the role carries whole: [] when it carries none`,
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": parts must be a record of parts, each { tools, fills, listens, skills, owes }: {} when the toolkit hands none`,
    ])
  })

  test("your folder written before components: the refusal names the file and what to write in it", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await writeFile(join(root, "code/toolkits/board.ts"), `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "board", name: "Board", settings: [], secrets: [], tools: {}, listens: [], publishes: {}, base: false, supervises: null, parts: {}, components: { garden: [] }, ended: async () => {} })\n`)
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    await mkdir(join(root, "older/toolkits"), { recursive: true })
    await writeFile(join(root, "older/toolkits/lamp.ts"), `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, call: async () => done("lit", true) } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, ended: async () => {} })\n`)
    await mkdir(join(root, "oldest/roles"), { recursive: true })
    await writeFile(join(root, "oldest/roles/counter.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const loaded = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), join(root, "older"), join(root, "oldest")], [], stop.signal)
    stop.abort()
    if (loaded.kind === "refused") throw new Error("the shipped code did not load")
    expect(loaded.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))).toEqual([
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": components must be a record of components, each a list of regions: {} when the toolkit declares none`,
      `${join(root, "oldest/roles/counter.ts")}: role "counter": template is named board now, and names the component the board starts from with its toolkit: write board: "board.garden" where you wrote template: "garden"`,
    ])
  })

  test("a region whose parameters are not a record of words is refused naming the file, the component and the region, and the folder beside it still loads", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await writeFile(join(root, "code/toolkits/board.ts"), `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "board", name: "Board", settings: [], secrets: [], tools: {}, listens: [], publishes: {}, base: false, supervises: null, parts: {}, components: { garden: [] }, ended: async () => {} })\n`)
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    const odd: readonly (readonly [string, string])[] = [
      ["null", "not null"],
      ['"todo"', "not a string"],
      ['["todo"]', "not a list"],
      ["{ kind: 3 }", 'and "kind" is a number'],
    ]
    const area = "{ column: 1, row: 1, columns: 12, rows: 1 }"
    const toolkitWith = (id: string, region: string): string =>
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "${id}", name: "Notes", settings: [], secrets: [], tools: {}, listens: [], publishes: { kept: { shape: "list", every: 60000, params: ["kind"], read: async () => [] } }, base: false, supervises: null, parts: {}, components: { plain: [{ id: "list", title: null, area: ${area}, component: "bound-list", source: { name: "${id}.kept", params: { kind: "todo" } } }], desk: [${region}] }, ended: async () => {} })\n`
    const written = odd.flatMap(([params], index) => [
      { folder: `shows${index}`, id: `shows${index}`, region: `{ id: "todo", title: null, area: ${area}, component: "shows${index}.plain", params: ${params} }` },
      { folder: `binds${index}`, id: `binds${index}`, region: `{ id: "list", title: null, area: ${area}, component: "bound-list", source: { name: "binds${index}.kept", params: ${params} } }` },
    ])
    for (const one of written) {
      await mkdir(join(root, one.folder, "toolkits"), { recursive: true })
      await writeFile(join(root, one.folder, "toolkits/notes.ts"), toolkitWith(one.id, one.region))
    }
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const loaded = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), ...written.map((one) => join(root, one.folder))], [], stop.signal)
    stop.abort()
    if (loaded.kind === "refused") throw new Error(`the code did not load: ${loaded.why}`)
    expect(loaded.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))).toEqual(
      odd.flatMap(([, words], index) => [
        `${join(root, `shows${index}/toolkits/notes.ts`)}: toolkit "shows${index}": components.desk holds the region "todo", where shows${index}.plain is given its parameters as a record of words, as { name: "value" }, ${words}`,
        `${join(root, `binds${index}/toolkits/notes.ts`)}: toolkit "binds${index}": components.desk holds the region "list", where binds${index}.kept is given its parameters as a record of words, as { name: "value" }, ${words}`,
      ]),
    )
  })

  test("your folder written before a toolkit named itself in words: the refusal names the file and what to write in it", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    await mkdir(join(root, "older/toolkits"), { recursive: true })
    await writeFile(join(root, "older/toolkits/lamp.ts"), `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, call: async () => done("lit", true) } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, components: {}, ended: async () => {} })\n`)
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const loaded = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), join(root, "older")], [], stop.signal)
    stop.abort()
    if (loaded.kind === "refused") throw new Error("the shipped code did not load")
    expect(loaded.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))).toEqual([
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": name must be the toolkit's name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr`,
    ])
  })

  test("your folder written before a list's fields had words, when and trims: the refusal names each file and what to write in it", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    const listing = (id: string, field: string): string =>
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "${id}", name: "Lamp", settings: [{ id: "${id}.shades", label: "Shades", default: [], control: { kind: "list", titledBy: "tone", starts: { tone: "" }, fields: [${field}] }, refuses: () => null }], secrets: [], tools: {}, listens: [], publishes: {}, base: false, supervises: null, parts: {}, components: {}, ended: async () => {} })\n`
    const older = {
      worded: listing("worded", `{ path: ["tone"], label: "Tone", control: { kind: "select", options: ["warm", "cold"] }, when: null }`),
      whened: listing("whened", `{ path: ["tone"], label: "Tone", control: { kind: "text", trims: true } }`),
      trimmed: listing("trimmed", `{ path: ["tone"], label: "Tone", control: { kind: "text" }, when: null }`),
    }
    await Promise.all(
      Object.entries(older).map(async ([folder, source]) => {
        await mkdir(join(root, `${folder}/toolkits`), { recursive: true })
        await writeFile(join(root, `${folder}/toolkits/lamp.ts`), source)
      }),
    )
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const loaded = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), ...Object.keys(older).map((folder) => join(root, folder))], [], stop.signal)
    stop.abort()
    if (loaded.kind === "refused") throw new Error("the shipped code did not load")
    const refused = loaded.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))
    expect(refused).toEqual([
      `${join(root, "worded/toolkits/lamp.ts")}: toolkit "worded": settings[0].control.fields[0].control.options[0] has no words: a select says what a person calls each option, like options: [{ value: "readOnlyGit", words: "Read-only git" }]`,
      `${join(root, "whened/toolkits/lamp.ts")}: toolkit "whened": settings[0].control.fields[0].when is missing: a field says when it applies, null for always, or the field and values it applies at, like when: { path: ["grants", "kind"], is: ["allow", "refuse"] }`,
      `${join(root, "trimmed/toolkits/lamp.ts")}: toolkit "trimmed": settings[0].control.fields[0].control.trims is missing: a text field says whether what is typed is trimmed, true for a name, an address or a path and false for a person's own words, like control: { kind: "text", trims: true }`,
    ])
  })

  test("your folder beside the shipped one: broken, the shipped code loads and the refusal names the file and line; built, each folder keeps its own output", async () => {
    const root = await scratch()
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    await mkdir(join(root, "code/roles"), { recursive: true })
    await writeFile(join(root, "code/roles/gardener.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    await mkdir(join(root, "mine/roles"), { recursive: true })
    await writeFile(join(root, "mine/roles/counter.ts"), `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" } })\n`)
    await writeFile(join(root, "mine/roles/broken.ts"), "export default defineRole({ id: \n")
    const world = { files: realWorld().files, clock: fakeWorld(FAKE_START).clock }
    const stop = new AbortController()
    const broken = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), join(root, "mine")], [], stop.signal)
    await rm(join(root, "mine/roles/broken.ts"))
    const built = await loadCode(world, realBuild(join(root, "builds"), SDK), async () => [join(root, "code"), join(root, "mine")], [], stop.signal)
    stop.abort()
    if (broken.kind === "refused" || built.kind === "refused") throw new Error("the shipped code did not load")
    const refused = broken.code.state().folders.flatMap((folder) => (folder.kind === "refused" ? [folder.why] : []))
    expect([broken.code.now().roles().map((role) => role.id), refused.length, refused[0]?.includes(`${join(root, "mine/roles/broken.ts")}:`)]).toEqual([["gardener"], 1, true] as never)
    expect([built.code.state().kind, built.code.now().listing(RoleId.spelled("counter")).map((one) => one.call)]).toEqual(["current", ["shelf.count"]] as never)
    expect(await filesIn(join(root, "builds"))).toEqual([expect.stringMatching(/^counter-/), expect.stringMatching(/^gardener-/), expect.stringMatching(/^shelf-/)])
  })
})
