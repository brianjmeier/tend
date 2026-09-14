import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, posix, resolve } from "node:path"

import {
  buildContextSourceBundle,
  contextSourceInventory,
  writeContextSourceBundle,
  type ContextSourceBundle,
} from "./context-source-bundle"

const projectRoot = resolve(import.meta.dir, "../..")
const decode = (bytes: Uint8Array): ContextSourceBundle =>
  JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))

const filesIn = async (directory: string): Promise<string[]> =>
  (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort()

test("the source bundle is deterministic and carries every file in the selected copy-owned examples", async () => {
  const [first, second] = await Promise.all([
    buildContextSourceBundle(projectRoot),
    buildContextSourceBundle(projectRoot),
  ])
  expect(first).toEqual(second)
  expect(first.at(-1)).toBe(10)

  const bundle = decode(first)
  expect(bundle.version).toBe(1)
  expect(bundle.files.map((file) => file.path)).toEqual(contextSourceInventory)
  for (const directory of ["context-builder", "shells", "pr-babysitters"]) {
    expect(bundle.files.filter((file) => file.path.startsWith(`${directory}/`)).map((file) => file.path.slice(directory.length + 1)))
      .toEqual(await filesIn(resolve(projectRoot, "examples/contexts", directory)))
  }
  expect(bundle.files.filter((file) => file.path.startsWith("guidance/")).map((file) => file.path.slice("guidance/".length)))
    .toEqual(await filesIn(resolve(projectRoot, "examples/guidance")))
})

test("the bundled resource materializes editable source for ordinary recovery loads", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-sources-"))
  try {
    const directory = join(root, "resource")
    await writeContextSourceBundle(projectRoot, directory)
    const manifest = decode(await readFile(join(directory, "manifest.json")))
    for (const file of manifest.files) {
      expect(await readFile(join(directory, file.path), "utf8")).toBe(file.utf8)
    }
    expect(await readFile(join(directory, "context-builder/tend.context.ts"), "utf8"))
      .toContain("defineContext")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the generic copy plan activates only Builder and keeps the other examples outside discovery", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  expect(bundle.initialCopies).toEqual([
    { sourcePrefix: "context-builder", destination: { root: "contexts", path: "context-builder" } },
    { sourcePrefix: "pr-babysitters", destination: { root: "examples", path: "pr-babysitters" } },
    { sourcePrefix: "shells", destination: { root: "examples", path: "shells" } },
  ])
  expect(bundle.configuration).toEqual({
    path: "context-builder/configuration.ts",
    slots: [
      { placeholder: "__TEND_INSTALLED_DRAFTS_ROOT__", value: "draftsRoot" },
      { placeholder: "__TEND_INSTALLED_TEMPLATES_ROOT__", value: "examplesRoot" },
    ],
  })
  const configuration = bundle.files.find((file) => file.path === bundle.configuration.path)!.utf8
  for (const slot of bundle.configuration.slots) {
    expect(configuration.match(new RegExp(slot.placeholder, "g"))?.length).toBe(1)
    expect(configuration).toContain(JSON.stringify(slot.placeholder))
  }
})

test("every carried relative import resolves inside the explicit bundle", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  const paths = new Set(bundle.files.map((file) => file.path))
  for (const file of bundle.files.filter((entry) =>
    /\.[cm]?[jt]sx?$/.test(entry.path) && !entry.path.includes(".test."),
  )) {
    const imports = [...file.utf8.matchAll(/(?:\bfrom\s+|\bimport\s*\()\s*["'](\.[^"']+)["']/g)]
    for (const match of imports) {
      const base = posix.normalize(posix.join(posix.dirname(file.path), match[1]!))
      const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
      expect(candidates.some((candidate) => paths.has(candidate)), `${file.path} imports ${match[1]}`).toBe(true)
    }
  }
})

test("the inventory contains only safe public UTF-8 source paths", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  for (const file of bundle.files) {
    expect(file.path).toBe(posix.normalize(file.path))
    expect(file.path).not.toStartWith("/")
    expect(file.path).not.toContain("..")
    expect(file.path).not.toMatch(/(^|\/)(node_modules|\.git|brian|dist|\.cache)(\/|$)/)
    expect(file.utf8.length).toBeGreaterThan(0)
  }
  expect(bundle.files.some((file) => file.path === "README.md")).toBe(true)
  expect(bundle.files.some((file) => file.path === "guidance/guidance.test.ts")).toBe(true)
})
