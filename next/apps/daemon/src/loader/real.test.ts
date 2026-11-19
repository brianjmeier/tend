import { afterAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import * as sdk from "../../../../packages/tend/src/index"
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
  await mkdir(join(folder, "code/tools"), { recursive: true })
  await mkdir(join(folder, "code/lib"), { recursive: true })
  return folder
}

const TOOL = `import { defineTool, done } from "tend"
import { says } from "../lib/says"

export default defineTool({
  id: "shelf",
  settings: [],
  secrets: [],
  actions: { count: { says, input: {}, onlyReads: true, call: async () => done("count", 0) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  ended: async () => {},
})
`

const helper = (says: string): string => `export const says = ${JSON.stringify(says)}\n`

type Shelf = { readonly default: { readonly id: string; readonly actions: { readonly count: { readonly says: string } } }; readonly marker: unknown }

const built = async (build: ReturnType<typeof realBuild>, entry: string): Promise<Shelf> => {
  const answer = await build(entry.slice(0, entry.indexOf("/tools/")), [entry], never)
  if (answer.kind === "refused") throw new Error(answer.why)
  return answer.modules.get(entry) as Shelf
}

const filesIn = async (folder: string): Promise<readonly string[]> =>
  (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name).sort()

describe("the real build", () => {
  test("a changed helper reloads the tool that imports it, under the same id", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
    await writeFile(entry, TOOL)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const build = realBuild(join(root, "builds"), SDK)
    const first = await built(build, entry)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts every item."))
    const second = await built(build, entry)
    expect([first.default.actions.count.says, second.default.id, second.default.actions.count.says]).toEqual(["Counts.", "shelf", "Counts every item."])
  })

  test("the tend a built tool imports is the daemon's own copy, so its values pass the daemon's checks", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
    await writeFile(entry, `${TOOL}export { defineTool as marker } from "tend"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry)
    expect(shelf.marker).toBe(sdk.defineTool)
  })

  test("tend is what the running program holds, not a file: a tool built in a folder with no path to packages/tend gets the values it is handed, and its output names no file of the SDK", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
    await writeFile(entry, `${TOOL}export { defineTool as marker } from "tend"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const held = { ...sdk, defineTool: (tool: unknown) => ({ ...(tool as object), heldBy: "the running program" }) }
    const shelf = await built(realBuild(join(root, "builds"), { tend: held }), entry)
    const outputs = (await readdir(join(root, "builds"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile())
    const texts = await Promise.all(outputs.map((one) => readFile(join(one.parentPath, one.name), "utf8")))
    expect([shelf.marker === held.defineTool, (shelf.default as unknown as { readonly heldBy: string }).heldBy]).toEqual([true, "the running program"])
    expect(texts.filter((text) => text.includes("packages/tend") || text.includes(import.meta.dir.split("/next/")[0]!))).toEqual([])
  })

  test("a specifier under tend that the program does not hold is refused at the build, naming it", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
    await writeFile(entry, `${TOOL}export { garden } from "tend/testing"\n`)
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."))
    const answer = await realBuild(join(root, "builds"), SDK)(join(root, "code"), [entry], never)
    expect(answer.kind === "refused" ? answer.why.includes("tend/testing") : answer.kind).toBe(true)
  })

  test("a tool in a folder of its own is built from its index.ts with the files beside it, and answered under that path", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf/index.ts")
    await mkdir(join(root, "code/tools/shelf"), { recursive: true })
    await writeFile(entry, TOOL.replace("../lib/says", "./says"))
    await writeFile(join(root, "code/tools/shelf/says.ts"), helper("Counts the folder's items."))
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry)
    expect([shelf.default.id, shelf.default.actions.count.says]).toEqual(["shelf", "Counts the folder's items."])
  })

  test("keeps only the last build's output", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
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

  test("a syntax error is refused naming the file it is in", async () => {
    const root = await scratch()
    const entry = join(root, "code/tools/shelf.ts")
    await writeFile(entry, TOOL)
    await writeFile(join(root, "code/lib/says.ts"), "export const says = ")
    const answer = await realBuild(join(root, "builds"), SDK)(join(root, "code"), [entry], never)
    expect(answer.kind === "refused" ? answer.why.includes("/code/lib/says.ts:") : answer.kind).toBe(true)
  })
})
