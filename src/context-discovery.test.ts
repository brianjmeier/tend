import { describe, expect, test } from "bun:test"
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  discoverContextDirectories,
  makeDirectoryFingerprinter,
  wholeTreePathIdentity,
} from "./context-discovery"
import { buildContextViewModule } from "./context-view"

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
  test("whole-tree logical identities use stable separators on every platform", () => {
    expect(wholeTreePathIdentity("lib\\nested\\helper.ts")).toBe(
      "lib/nested/helper.ts",
    )
  })

  test("the fingerprint is stable while nothing changes", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const first = await fingerprint(directory)
    const second = await fingerprint(directory)
    expect(second.whole).toBe(first.whole)
    expect(second.activation).toBe(first.activation)
  })

  test("a view-only external transitive edit changes whole and the built module, never activation", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-view")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { label } from "./nested"`,
    )
    const nested = join(shared, "nested.ts")
    await writeFile(nested, `export const label = "one"`)
    await symlink(join(shared, "helper.ts"), join(directory, "view-helper.ts"))
    const viewPath = join(directory, "tend.view.tsx")
    await writeFile(
      viewPath,
      `import { label } from "./view-helper"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    const beforeSource = await buildContextViewModule(viewPath)
    await writeFile(nested, `export const label = "two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildContextViewModule(viewPath)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
    expect(beforeSource).toContain("one")
    expect(afterSource).toContain("two")
    expect(afterSource).not.toBe(beforeSource)
  })

  test("a directory-linked dependency used only by the view participates in whole", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-view-directory")
    await mkdir(shared)
    const helper = join(shared, "helper.ts")
    await writeFile(helper, `export const label = "one"`)
    await symlink(shared, join(directory, "view-lib"))
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "./view-lib/helper"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    await writeFile(helper, `export const label = "two"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a browser-conditional package edge fingerprints the bytes the view bundle uses", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const packageDirectory = join(root, "node_modules", "conditional-pkg")
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({
        name: "conditional-pkg",
        type: "module",
        exports: { ".": { browser: "./browser.js", default: "./default.js" } },
      }),
    )
    await writeFile(
      join(packageDirectory, "default.js"),
      `export const label = "default"`,
    )
    const browser = join(packageDirectory, "browser.js")
    await writeFile(browser, `export const label = "browser-one"`)
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "conditional-pkg"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    const beforeSource = await buildContextViewModule(
      join(directory, "tend.view.tsx"),
    )
    await writeFile(browser, `export const label = "browser-two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildContextViewModule(
      join(directory, "tend.view.tsx"),
    )

    expect(beforeSource).toContain("browser-one")
    expect(afterSource).toContain("browser-two")
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a legacy browser-field package edge fingerprints the browser replacement", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const packageDirectory = join(root, "node_modules", "legacy-browser-pkg")
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({
        name: "legacy-browser-pkg",
        type: "module",
        main: "./default.js",
        browser: "./browser.js",
      }),
    )
    await writeFile(
      join(packageDirectory, "default.js"),
      `export const label = "default"`,
    )
    const browser = join(packageDirectory, "browser.js")
    await writeFile(browser, `export const label = "browser-one"`)
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "legacy-browser-pkg"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    const beforeSource = await buildContextViewModule(
      join(directory, "tend.view.tsx"),
    )
    await writeFile(browser, `export const label = "browser-two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildContextViewModule(
      join(directory, "tend.view.tsx"),
    )

    expect(beforeSource).toContain("browser-one")
    expect(afterSource).toContain("browser-two")
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("same-byte view dependency retargeting preserves its physical identity in whole", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const first = join(root, "view-first.ts")
    const second = join(root, "view-second.ts")
    const bytes = `export const label = "same"`
    await writeFile(first, bytes)
    await writeFile(second, bytes)
    const link = join(directory, "view-helper.ts")
    await symlink(first, link)
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "./view-helper"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    await unlink(link)
    await symlink(second, link)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a view-only external cycle and dangling-restored edge remain finite and participate in whole", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-view-cycle")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `import "./cycle"\nexport { label } from "./value"`,
    )
    await writeFile(join(shared, "cycle.ts"), `import "./helper"`)
    const value = join(shared, "value.ts")
    await writeFile(value, `export const label = "present"`)
    await symlink(join(shared, "helper.ts"), join(directory, "view-helper.ts"))
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "./view-helper"\nexport default () => label`,
    )
    const fingerprint = makeDirectoryFingerprinter()

    const present = await fingerprint(directory)
    await unlink(value)
    const dangling = await fingerprint(directory)
    await writeFile(value, `export const label = "restored"`)
    const restored = await fingerprint(directory)

    expect(dangling.whole).not.toBe(present.whole)
    expect(restored.whole).not.toBe(dangling.whole)
    expect(dangling.activation).toBe(present.activation)
    expect(restored.activation).toBe(present.activation)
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

  test("an imported symbolic link hashes its external target's content", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "v1"`)
    await symlink(external, join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(external, `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an unused file alias to an imported target changes only the whole fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "shared"`)
    await symlink(external, join(directory, "a.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./a"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await symlink(external, join(directory, "z.ts"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("an unused directory alias to an imported target changes only the whole fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-directory")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "shared"`)
    await symlink(shared, join(directory, "a-lib"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./a-lib/helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await symlink(shared, join(directory, "z-unused-lib"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("two imported aliases keep their identities when an unused third alias is added", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "shared"`)
    await symlink(external, join(directory, "a.ts"))
    await symlink(external, join(directory, "b.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      [
        `import { title as a } from "./a"`,
        `import { title as b } from "./b"`,
        `export default a + b`,
      ].join("\n"),
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await symlink(external, join(directory, "z.ts"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("retargeting the imported alias changes activation even when target bytes match", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const first = join(root, "first-helper.ts")
    const second = join(root, "second-helper.ts")
    const identical = `export const title = "same bytes"`
    await writeFile(first, identical)
    await writeFile(second, identical)
    const alias = join(directory, "helper.ts")
    await symlink(first, alias)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await unlink(alias)
    await symlink(second, alias)
    const after = await fingerprint(directory)

    expect(after.activation).not.toBe(before.activation)
  })

  test("an in-tree same-byte imported retarget changes the whole pair", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const first = join(directory, "first-helper.ts")
    const second = join(directory, "second-helper.ts")
    const identical = `export const title = "same bytes"`
    await writeFile(first, identical)
    await writeFile(second, identical)
    const alias = join(directory, "helper.ts")
    await symlink(first, alias)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await unlink(alias)
    await symlink(second, alias)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external linked entry dependency includes its transitive sibling", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(join(shared, "nested.ts"), `export const title = "v1"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(join(shared, "nested.ts"), `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("nested external directories in a linked entry graph are fingerprinted", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(join(shared, "nested", "deeper"), { recursive: true })
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested/deeper/value"`,
    )
    await writeFile(
      join(shared, "nested", "deeper", "value.ts"),
      `export const title = "v1"`,
    )
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(
      join(shared, "nested", "deeper", "value.ts"),
      `export const title = "v2"`,
    )
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("retargeting a linked entry dependency replaces its external graph", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const first = join(root, "first")
    const second = join(root, "second")
    await mkdir(first)
    await mkdir(second)
    await writeFile(join(first, "helper.ts"), `export { title } from "./value"`)
    await writeFile(join(first, "value.ts"), `export const title = "first"`)
    await writeFile(join(second, "helper.ts"), `export { title } from "./value"`)
    await writeFile(join(second, "value.ts"), `export const title = "second"`)
    const link = join(directory, "helper.ts")
    await symlink(join(first, "helper.ts"), link)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await unlink(link)
    await symlink(join(second, "helper.ts"), link)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external import cycle is finite and every reached file participates", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-cycle")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `import "./cycle"\nexport const title = "helper"`,
    )
    await writeFile(join(shared, "cycle.ts"), `import "./helper"\n// v1`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(join(shared, "cycle.ts"), `import "./helper"\n// v2`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external graph's dangling and restored transitions change the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-transition")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./value"`,
    )
    const value = join(shared, "value.ts")
    await writeFile(value, `export const title = "present"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const present = await fingerprint(directory)

    await unlink(value)
    const dangling = await fingerprint(directory)
    await writeFile(value, `export const title = "restored"`)
    const restored = await fingerprint(directory)

    expect(dangling.whole).not.toBe(present.whole)
    expect(dangling.activation).not.toBe(present.activation)
    expect(restored.whole).not.toBe(dangling.whole)
    expect(restored.activation).not.toBe(dangling.activation)
  })

  test("a linked directory is walked through to its external files", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "v1"`)
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./lib/helper"\nexport default title\n`,
    )
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(join(shared, "helper.ts"), `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("a symbolic-link directory cycle is walked once by real path", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const nested = join(directory, "lib")
    await mkdir(nested)
    await writeFile(join(nested, "helper.ts"), "// v1\n")
    await symlink(directory, join(nested, "back-to-context"))
    const fingerprint = makeDirectoryFingerprinter()

    const before = await fingerprint(directory)
    await writeFile(join(nested, "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
  })

  test("a dangling symbolic link is skipped like a missing file", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await symlink(join(root, "missing.ts"), join(directory, "dangling.ts"))
    const after = await fingerprint(directory)

    expect(after).toEqual(before)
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

  test("a same-size byte change with the original mtime changes both fingerprints", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const entry = join(directory, "tend.context.ts")
    const fixedTime = new Date("2026-01-02T03:04:05.000Z")
    await writeFile(entry, `export default "one"\n`)
    await utimes(entry, fixedTime, fixedTime)
    const fingerprint = makeDirectoryFingerprinter()
    const before = await fingerprint(directory)

    await writeFile(entry, `export default "two"\n`)
    await utimes(entry, fixedTime, fixedTime)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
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
