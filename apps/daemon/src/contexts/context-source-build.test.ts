import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, mkdir, writeFile, rm, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createContextSourceManifest, type CapturedContextSource } from "./context-source-snapshot"
import { digestEncodedContextTransferFiles } from "./context-transfer"
import { buildCapturedContextSource, buildCapturedContextSourceInProcess, prepareCapturedContextSource } from "./context-source-build"
import { collectContextTransferSnapshotInProcess } from "./context-discovery"
import { buildContextBundle } from "./context-build"

let runtime: DaemonRuntime
const roots: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})
const temporary = async () => {
  const path = await mkdtemp(join(tmpdir(), "tend-captured-build-")); roots.push(path); return path
}
const captured = (source: Record<string, string>): CapturedContextSource => {
  const bytes = Object.entries(source).map(([path, contents]) => ({ path, bytes: Buffer.from(contents) }))
  const files = bytes.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createContextSourceManifest(bytes), files, sourceDigest: digestEncodedContextTransferFiles(files) }
}
const controller = `
import { defineContext, local } from "tend"
import { title } from "./lib"
const terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
export default defineContext({ id: "captured", title, machine: local({ terminal }) })
`
const valid = (extra: Record<string, string> = {}) => captured({ "tend.context.ts": controller, "lib.ts": `export const title = "Captured"`, ...extra })
const build = (source: CapturedContextSource) => buildCapturedContextSource({ runtime, source })

test("captured extensionless controller dependencies evaluate to the actual SDK config", async () => {
  const stateDirectory = await temporary()
  const source = valid()
  const result = await prepareCapturedContextSource({ runtime, source, stateDirectory })
  expect(result.config.id).toBe("captured")
  expect(result.config.title).toBe("Captured")
  expect(result.config.machine.transport).toBe("local")
  expect(result.sourceDigest).toBe(source.sourceDigest)
  expect(result.view).toEqual({ status: "absent" })
  expect(await readdir(join(stateDirectory, "context-builds"))).toEqual([])
}, 20_000)

test("original source edits and ambient packages cannot replace captured modules", async () => {
  const root = await temporary()
  await mkdir(join(root, "node_modules", "ambient"), { recursive: true })
  await writeFile(join(root, "node_modules", "ambient", "index.js"), "export default 1")
  const source = valid()
  await writeFile(join(root, "lib.ts"), "throw new Error('later source')")
  const result = await prepareCapturedContextSource({ runtime, source, stateDirectory: root })
  expect(result.config.title).toBe("Captured")
  for (const specifier of ["ambient", join(root, "lib.ts"), "../lib", "@ui/ambient", "./missing"]) {
    await expect(build(captured({ "tend.context.ts": `import x from ${JSON.stringify(specifier)}; export default x` }))).rejects.toThrow("captured source")
  }
}, 20_000)

test("relative index imports work but ambiguous extensionless imports refuse", async () => {
  const indexed = captured({ "tend.context.ts": controller, "lib/index.ts": `export const title = "Index"` })
  const result = await prepareCapturedContextSource({ runtime, source: indexed, stateDirectory: await temporary() })
  expect(result.config.title).toBe("Index")
  await expect(build(valid({ "lib.js": `export const title = "Ambiguous"` }))).rejects.toThrow("ambiguous")
}, 20_000)

test("an extensionless import resolves in Bun's own order: a code module before its JSON, a file before its folder's index", async () => {
  const titled = (files: Record<string, string>) => captured({ "tend.context.ts": controller, ...files })
  // The pair every station with settings holds (WC-13): settings.ts beside settings.json.
  const settingsPair = captured({
    "tend.context.ts": controller.replace('import { title } from "./lib"', 'import { title } from "./settings"'),
    "settings.ts": `export const title = "Code"`,
    "settings.json": '{"title":"Data"}',
  })
  expect((await prepareCapturedContextSource({ runtime, source: settingsPair, stateDirectory: await temporary() })).config.title).toBe("Code")
  const beside = titled({ "lib.ts": `export const title = "File"`, "lib/index.ts": `export const title = "Index"` })
  expect((await prepareCapturedContextSource({ runtime, source: beside, stateDirectory: await temporary() })).config.title).toBe("File")
  // Bun never reaches .jsonc without its extension, so neither does a capture.
  await expect(build(titled({ "lib.jsonc": '{"title":"Commented"}' }))).rejects.toThrow("not in the captured source")
}, 20_000)

test("a stem holding an .mts or .cts module refuses rather than falling through to its JSON or its folder's index", async () => {
  /* Bun's order on 1.4.2 is .tsx .jsx .mts .ts .mjs .js .cts .cjs .json: on
     disk `./lib` beside lib.mts loads lib.mts, which a capture cannot load. */
  const titled = (files: Record<string, string>) => captured({ "tend.context.ts": controller, ...files })
  const mts = `export const title = "Mts"`
  const cts = `export const title = "Cts"`
  await expect(build(titled({ "lib.mts": mts, "lib.json": '{"title":"Json"}' }))).rejects.toThrow("unsupported")
  await expect(build(titled({ "lib.mts": mts, "lib/index.ts": `export const title = "Index"` }))).rejects.toThrow("unsupported")
  await expect(build(titled({ "lib.cts": cts, "lib.json": '{"title":"Json"}' }))).rejects.toThrow("unsupported")
  await expect(build(titled({ "lib.mts": mts, "lib.ts": `export const title = "Ts"` }))).rejects.toThrow("ambiguous")
  await expect(build(titled({ "lib/index.cts": cts, "lib/index.json": '{"title":"Json"}' }))).rejects.toThrow("unsupported")
}, 20_000)

test("the shipped Workers tree builds captured to the same station it builds from disk", async () => {
  const directory = join(import.meta.dir, "../../../../examples/contexts/brian/contexts/workers")
  const snapshot = await collectContextTransferSnapshotInProcess(directory)
  expect(snapshot.files.map(file => file.path)).toEqual(expect.arrayContaining(["settings.ts", "settings.json", "tend.context.ts"]))
  const files = snapshot.files.map(file => ({ path: file.path, contents: file.contents }))
  const manifest = createContextSourceManifest(files.map(file => ({ path: file.path, bytes: Buffer.from(file.contents, "base64") })))
  const source = { manifest, files, sourceDigest: digestEncodedContextTransferFiles(files) }
  const inProcess = await buildCapturedContextSourceInProcess(source, await temporary())
  expect(inProcess.view.status).toBe("built")
  const fromCapture = (await prepareCapturedContextSource({ runtime, source, stateDirectory: await temporary() })).config
  const fromDisk = (await buildContextBundle({ runtime, entryPath: join(directory, "tend.context.ts"), directoryName: "workers", stateDirectory: await temporary() })).config
  expect(fromCapture.id).toBe(fromDisk.id)
  expect(fromCapture.title).toBe(fromDisk.title)
  /* `./settings` resolved to settings.ts on both sides: the declared settings, not settings.json's values. */
  expect(Object.keys(fromCapture.settings ?? {})).toEqual(Object.keys(fromDisk.settings ?? {}))
  expect(Object.keys(fromDisk.settings ?? {})).toContain("gcloudAuth")
}, 60_000)

test("captured JSON imports are data, not ambient resolver metadata", async () => {
  const source = captured({
    "tend.context.ts": controller.replace('import { title } from "./lib"', 'import data from "./package.json"; const title = data.title'),
    "package.json": '{"type":"commonjs","title":"Captured data"}',
  })
  const result = await prepareCapturedContextSource({ runtime, source, stateDirectory: await temporary() })
  expect(result.config.title).toBe("Captured data")
  await expect(build(valid({ "tend.context.ts": 'import guide from "./guide.md" with { type: "text" }; export default guide', "guide.md": "data" }))).rejects.toThrow("text and asset imports are unsupported")
}, 20_000)

test("a captured settings.json reaches tend/settings", async () => {
  const source = captured({
    "tend.context.ts": `
import { defineContext, local } from "tend"
import values from "tend/settings"
const terminal = { id: "fake", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) }
export default defineContext({ id: "captured", title: JSON.stringify(values), machine: local({ terminal }) })
`,
    "settings.json": '{"login":"brian","repositories":["me/app"]}',
  })
  const result = await prepareCapturedContextSource({ runtime, source, stateDirectory: await temporary() })
  expect(result.config.title).toBe('{"login":"brian","repositories":["me/app"]}')
}, 20_000)

test("view compilation uses captured code and style candidates without shared-root scans", async () => {
  const source = valid({ "tend.view.tsx": `import { label } from "./view-label"; export default function View() { return <div className="p-[37px]">{label}</div> }`, "view-label.ts": `export const label = "Captured view"` })
  const result = await build(source)
  expect(result.view.status).toBe("built")
  if (result.view.status !== "built") throw new Error("view did not build")
  expect(result.view.source).toContain("Captured view")
  expect(result.view.source).toContain("37px")
  expect(result.view.source).toContain("tend.view.react")
}, 20_000)

test("failed view compilation remains distinct from a valid controller", async () => {
  const result = await prepareCapturedContextSource({ runtime, source: valid({ "tend.view.tsx": "export default function (" }), stateDirectory: await temporary() })
  expect(result.config.id).toBe("captured")
  expect(result.view.status).toBe("failed")
}, 20_000)

test("missing static view dependencies refuse captured preparation", async () => {
  await expect(build(valid({ "tend.view.tsx": `import x from "./unlisted"; export default x` }))).rejects.toThrow("captured source")
}, 20_000)

test("the existing view world fence still rejects daemon imports", async () => {
  const result = await build(valid({ "tend.view.tsx": `import { readFile } from "node:fs"; export default readFile` }))
  expect(result.view.status).toBe("failed")
  if (result.view.status !== "failed") throw new Error("view unexpectedly built")
  expect(result.view.detail).toContain("browser")
}, 20_000)

test("tampered serialized bytes and source digest refuse inside the worker", async () => {
  const source = valid()
  await expect(build({ ...source, files: source.files.map(file => ({ ...file, contents: Buffer.from("tampered").toString("base64") })) })).rejects.toThrow("captured source")
  await expect(build({ ...source, sourceDigest: "0".repeat(64) })).rejects.toThrow("captured source")
}, 20_000)

test("literal dynamic imports use the captured map while runtime loading remains runtime code", async () => {
  const literal = valid({ "tend.context.ts": controller.replace('import { title } from "./lib"', 'const { title } = await import("./lib")') })
  const result = await prepareCapturedContextSource({ runtime, source: literal, stateDirectory: await temporary() })
  expect(result.config.title).toBe("Captured")
  const required = valid({ "tend.context.ts": controller.replace('import { title } from "./lib"', 'const { title } = require("./lib")') })
  expect((await prepareCapturedContextSource({ runtime, source: required, stateDirectory: await temporary() })).config.title).toBe("Captured")
  const runtimeLoading = await build(valid({ "tend.context.ts": controller + '\nexport const runtimeImport = (name: string) => import(name)' }))
  expect(Buffer.from(runtimeLoading.controllerSource, "base64").toString()).toContain("import(name)")
}, 20_000)

test("ambient compiler metadata and sibling style files cannot affect captured builds", async () => {
  const root = await temporary()
  await writeFile(join(root, "tsconfig.json"), '{"compilerOptions":{"jsxImportSource":"ambient-jsx","paths":{"*": ["ambient.ts"]}}}')
  await writeFile(join(root, "package.json"), '{"type":"commonjs","imports":{"#ambient":"./ambient.ts"}}')
  await writeFile(join(root, "ambient.tsx"), 'export const ambient = "p-[9876px]"')
  const previous = process.env.TMPDIR
  process.env.TMPDIR = root
  try {
    const result = await build(valid({ "tend.view.tsx": 'export default function View() { return <div className="p-[37px]" /> }' }))
    expect(result.view.status).toBe("built")
    if (result.view.status !== "built") throw new Error("view did not build")
    expect(result.view.source).toContain("37px")
    expect(result.view.source).not.toContain("9876px")
    await expect(build(valid({ "tsconfig.json": "{}" }))).rejects.toThrow("does not accept authored")
  } finally {
    if (previous === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = previous
  }
}, 20_000)

test("root disposal cleans compiler scratch after the worker has created it", async () => {
  const root = await temporary()
  const previous = process.env.TMPDIR
  process.env.TMPDIR = root
  try {
    const source = valid({ "tend.view.tsx": 'export default function View() { return <div /> }', "candidates.ts": "// " + "p-[37px] ".repeat(1_000_000) })
    let buildResult: "completed" | "refused" | undefined
    const pending = build(source).then(
      () => { buildResult = "completed"; return buildResult },
      () => { buildResult = "refused"; return buildResult },
    )
    let compilerDirectory: string | undefined
    while (!compilerDirectory) {
      if (buildResult !== undefined) throw new Error(`the build ${buildResult} before starting its compiler`)
      for (const name of await readdir(root)) {
        if (!name.startsWith("tend-context-discovery-")) continue
        for (const child of await readdir(join(root, name)).catch(() => [])) {
          if (child.startsWith("captured-compiler-")) compilerDirectory = join(root, name, child)
        }
      }
      if (!compilerDirectory) await Bun.sleep(1)
    }
    expect(compilerDirectory).toBeDefined()
    await runtime.dispose()
    expect(await pending).toBe("refused")
    expect(await readdir(root)).toEqual([])
  } finally {
    if (previous === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = previous
  }
}, 20_000)
