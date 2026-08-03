import { describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  discoverContextDirectories,
  makeDirectoryFingerprinter,
} from "./context-discovery"

const temporaryRoot = () => mkdtemp(join(tmpdir(), "tend-contexts-"))

const contextDirectory = async (root: string, name: string) => {
  const directory = join(root, name)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.context.ts"), `// ${name}\n`)
  return directory
}

describe("discoverContextDirectories", () => {
  test("finds direct child directories holding a tend.context.ts, sorted", async () => {
    const root = await temporaryRoot()
    await contextDirectory(root, "workers")
    await contextDirectory(root, "planner")
    await mkdir(join(root, "no-entry"), { recursive: true })
    await writeFile(join(root, "a-file.ts"), "// not a directory\n")
    const found = await discoverContextDirectories(root)
    expect(found.map((directory) => directory.name)).toEqual([
      "planner",
      "workers",
    ])
  })

  test("one level deep — a nested context dir is not discovered", async () => {
    const root = await temporaryRoot()
    await contextDirectory(root, "outer")
    await contextDirectory(join(root, "outer"), "inner")
    const found = await discoverContextDirectories(root)
    expect(found.map((directory) => directory.name)).toEqual(["outer"])
  })

  test("dot-directories and .bak directories are skipped whole", async () => {
    const root = await temporaryRoot()
    await contextDirectory(root, ".hidden")
    await contextDirectory(root, "old.bak")
    await contextDirectory(root, "live")
    const found = await discoverContextDirectories(root)
    expect(found.map((directory) => directory.name)).toEqual(["live"])
  })

  test("a missing root answers no contexts — first boot has nothing yet", async () => {
    const root = join(await temporaryRoot(), "never-created")
    expect(await discoverContextDirectories(root)).toEqual([])
  })

  test("an unreadable root is a loud failure, never an empty canvas", async () => {
    const root = await temporaryRoot()
    await contextDirectory(root, "live")
    await chmod(root, 0o000)
    try {
      await expect(discoverContextDirectories(root)).rejects.toThrow()
    } finally {
      await chmod(root, 0o755)
    }
  })
})

describe("makeDirectoryFingerprinter", () => {
  test("the fingerprint is stable while nothing changes", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const first = await fingerprint(directory)
    const second = await fingerprint(directory)
    expect(second.whole).toBe(first.whole)
    expect(second.activation).toBe(first.activation)
  })

  test("an edited file changes both fingerprints", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.context.ts"), "// changed\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("a tend.view.tsx edit changes the whole fingerprint, not the activation one", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(join(directory, "tend.view.tsx"), "// view v1\n")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.view.tsx"), "// view v2\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a helper imported only by the view rebundles without reactivating", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { headline } from "./view-helper"\nexport default () => headline`,
    )
    await writeFile(
      join(directory, "view-helper.ts"),
      `export const headline = "v1"`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(
      join(directory, "view-helper.ts"),
      `export const headline = "v2"`,
    )
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a side-effect dependency in the entry import graph reactivates", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(
      join(directory, "tend.context.ts"),
      `import "./entry-helper"\n`,
    )
    await writeFile(join(directory, "entry-helper.ts"), `globalThis.mark = "v1"`)
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "entry-helper.ts"), `globalThis.mark = "v2"`)
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("dot-files and .bak names do not participate", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, ".DS_Store"), "junk")
    await writeFile(join(directory, "tend.context.ts.bak"), "old copy")
    await mkdir(join(directory, ".git"), { recursive: true })
    await writeFile(join(directory, ".git", "HEAD"), "ref")
    await mkdir(join(directory, "drafts.bak"), { recursive: true })
    await writeFile(join(directory, "drafts.bak", "x.ts"), "draft")
    const after = await fingerprint(directory)
    expect(after.whole).toBe(before.whole)
  })

  test("every plain file counts, not just source files", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "notes.md"), "the plan\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })

  test("nested files participate — the hash walks the whole tree", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await mkdir(join(directory, "lib"), { recursive: true })
    await writeFile(join(directory, "lib", "helper.ts"), "// v1\n")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "lib", "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })

  test("a same-size same-content rewrite with a fresh timestamp keeps the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.context.ts"), "// workers\n")
    await utimes(join(directory, "tend.context.ts"), new Date(), new Date())
    const after = await fingerprint(directory)
    expect(after.whole).toBe(before.whole)
  })

  test("a removed file changes the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(join(directory, "extra.ts"), "// extra\n")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)
    await rm(join(directory, "extra.ts"))
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })
})
