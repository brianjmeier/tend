import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, spyOn, test } from "bun:test"
import * as fsPromises from "node:fs/promises"
import {
  chmod,
  mkdir,
  mkdtemp,
  rename,
  rm,
  symlink,
  truncate,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  collectContextTransferSnapshot,
  collectContextTransferSnapshotInProcess,
  collectContextTransferFiles,
  discoverContextDirectories,
  discoverStationDirectories,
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

  test("the old tend.context.ts entry still loads by its own path", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    expect(await discoverContextDirectories(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.context.ts"),
        origin: "written",
      },
    ])
  })

  test("the new tend.station.ts entry loads by its own path", async () => {
    const root = await temporaryRoot()
    const directory = join(root, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "tend.station.ts"), "// workers\n")
    expect(await discoverContextDirectories(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("a directory holding both entry names refuses, naming the pair to keep one", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(join(directory, "tend.station.ts"), "// both\n")
    expect(await discoverContextDirectories(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.station.ts"),
        origin: "written",
        failure: `${directory} holds both tend.station.ts and tend.context.ts — keep one.`,
      },
    ])
  })

  test("discovers a direct context-directory symlink by its board name", async () => {
    const root = await temporaryRoot()
    const contexts = join(root, "contexts")
    const source = await contextDirectory(join(root, "versioned"), "planner")
    await mkdir(contexts)
    await symlink(source, join(contexts, "planner"))

    expect(await discoverContextDirectories(contexts)).toEqual([
      {
        name: "planner",
        directory: join(contexts, "planner"),
        entryPath: join(contexts, "planner", "tend.context.ts"),
        origin: "written",
      },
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

  test("an unreadable root is a loud failure, never an empty board", async () => {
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

describe("stations from two roots", () => {
  test("a name in both roots answers once — the user's directory, origin written", async () => {
    const root = await temporaryRoot()
    const contextsRoot = join(root, "contexts")
    const nativeRoot = join(root, "native")
    const written = await contextDirectory(contextsRoot, "planner")
    await contextDirectory(nativeRoot, "planner")
    const found = await discoverStationDirectories({
      contextsRoot,
      nativeStationsRoot: nativeRoot,
    })
    expect(found).toEqual([
      {
        name: "planner",
        directory: written,
        entryPath: join(written, "tend.context.ts"),
        origin: "written",
      },
    ])
  })

  test("a native root missing on disk answers only the written names", async () => {
    const root = await temporaryRoot()
    const contextsRoot = join(root, "contexts")
    const written = await contextDirectory(contextsRoot, "planner")
    const found = await discoverStationDirectories({
      contextsRoot,
      nativeStationsRoot: join(root, "never-created"),
    })
    expect(found).toEqual([
      {
        name: "planner",
        directory: written,
        entryPath: join(written, "tend.context.ts"),
        origin: "written",
      },
    ])
  })

  test("a native-only name answers origin native, composed beside source and overlay", async () => {
    const root = await temporaryRoot()
    const contextsRoot = join(root, "contexts")
    const nativeRoot = join(root, "native")
    const composedRoot = join(root, "state", "stations")
    await contextDirectory(contextsRoot, "planner")
    const browser = await contextDirectory(nativeRoot, "browser")
    const found = await discoverStationDirectories({
      contextsRoot,
      nativeStationsRoot: nativeRoot,
      composedStationsRoot: composedRoot,
    })
    expect(found).toEqual([
      {
        name: "browser",
        directory: join(composedRoot, "browser"),
        entryPath: join(composedRoot, "browser", "tend.context.ts"),
        origin: "native",
        source: browser,
        overlay: join(contextsRoot, "browser"),
      },
      {
        name: "planner",
        directory: join(contextsRoot, "planner"),
        entryPath: join(contextsRoot, "planner", "tend.context.ts"),
        origin: "written",
      },
    ])
  })

  test("an overlay holding no entry does not shadow the native it belongs to", async () => {
    const root = await temporaryRoot()
    const contextsRoot = join(root, "contexts")
    const nativeRoot = join(root, "native")
    const composedRoot = join(root, "state", "stations")
    const browser = await contextDirectory(nativeRoot, "browser")
    const overlay = join(contextsRoot, "browser")
    await mkdir(overlay, { recursive: true })
    await writeFile(join(overlay, "settings.json"), "{}")
    const found = await discoverStationDirectories({
      contextsRoot,
      nativeStationsRoot: nativeRoot,
      composedStationsRoot: composedRoot,
    })
    expect(found).toEqual([
      {
        name: "browser",
        directory: join(composedRoot, "browser"),
        entryPath: join(composedRoot, "browser", "tend.context.ts"),
        origin: "native",
        source: browser,
        overlay,
      },
    ])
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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

  test("a symlinked context directory shares the ui root its view builds against", async () => {
    const root = await temporaryRoot()
    const contexts = join(root, "contexts")
    /* The link's target lives under its own parent, so the ui directory
       beside the contexts root is not the one beside the target. */
    const source = await contextDirectory(
      join(root, "elsewhere", "versions"),
      "planner",
    )
    await mkdir(contexts)
    await symlink(source, join(contexts, "planner"))
    const directory = join(contexts, "planner")
    const button = join(root, "ui", "button.tsx")
    await mkdir(join(root, "ui"))
    await writeFile(button, `export const Button = () => "one"`)
    const viewPath = join(directory, "tend.view.tsx")
    await writeFile(
      viewPath,
      [
        `import { Button } from "@ui/button"`,
        `export default () => Button()`,
      ].join("\n"),
    )

    const beforeSource = await buildContextViewModule(viewPath)
    const before = await collectContextTransferSnapshotInProcess(directory)
    await writeFile(button, `export const Button = () => "two"`)
    const afterSource = await buildContextViewModule(viewPath)
    const after = await collectContextTransferSnapshotInProcess(directory)

    /* The builder resolved the ui beside the contexts root; discovery
       carried and hashed that same file rather than one beside the link's
       target — where nothing exists at all. */
    expect(beforeSource).toContain("one")
    expect(afterSource).toContain("two")
    expect(
      before.files
        .filter((file) => file.path === ".tend-ui/button.tsx")
        .map((file) => Buffer.from(file.contents, "base64").toString()),
    ).toEqual([`export const Button = () => "one"`])
    expect(after.fingerprint.whole).not.toBe(before.fingerprint.whole)
    expect(after.fingerprint.activation).toBe(before.fingerprint.activation)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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
    const fingerprint = makeDirectoryFingerprinter(runtime)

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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)

    const before = await fingerprint(directory)
    await writeFile(join(nested, "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
  })

  test("a dangling symbolic link is skipped like a missing file", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter(runtime)
    const before = await fingerprint(directory)

    await symlink(join(root, "missing.ts"), join(directory, "dangling.ts"))
    const after = await fingerprint(directory)

    expect(after).toEqual(before)
  })

  test("a tend.view.tsx edit changes the whole fingerprint, not the activation one", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    await writeFile(join(directory, "tend.view.tsx"), "// view v1\n")
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "entry-helper.ts"), `globalThis.mark = "v2"`)
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("dot-files and .bak names do not participate", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "lib", "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })

  test("a same-size same-content rewrite with a fresh timestamp keeps the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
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
    const fingerprint = makeDirectoryFingerprinter(runtime)
    const before = await fingerprint(directory)
    await rm(join(directory, "extra.ts"))
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })
})

describe("collectContextTransferFiles", () => {
  test("collects the complete logical tree, flattening external links and cutting cycles", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const external = join(root, "external")
    await mkdir(external)
    await writeFile(join(external, "helper.ts"), "export const value = 7\n")
    await symlink(external, join(directory, "lib"))
    await symlink(directory, join(external, "cycle"))
    await writeFile(join(directory, "notes.md"), "notes\n")
    await writeFile(join(directory, ".secret"), "skip\n")

    const files = await collectContextTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "lib/helper.ts",
      "notes.md",
      "tend.context.ts",
    ])
    expect(
      Buffer.from(files[0]!.contents, "base64").toString("utf8"),
    ).toBe("export const value = 7\n")
  })

  test("collects a JSON dependency through a linked external library", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(join(shared, "selection.json"), `{"mode":"work"}\n`)
    await writeFile(
      join(shared, "helper.ts"),
      `import selection from "./selection.json"\nexport const mode = selection.mode\n`,
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { mode } from "./lib/helper"\nexport default mode\n`,
    )

    const snapshot = await collectContextTransferSnapshot(directory, runtime)

    expect(
      Buffer.from(
        snapshot.files.find((file) => file.path === "lib/selection.json")!
          .contents,
        "base64",
      ).toString("utf8"),
    ).toBe(`{"mode":"work"}\n`)
  })

  test("refuses a direct out-of-tree relative dependency instead of emitting an incomplete transfer", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const shared = join(root, "contexts", "shared")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "../shared/helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      'The context "workers" cannot be transferred: "tend.context.ts" imports "../shared/helper", which resolves outside that context. Use an in-context path such as "./lib/...".',
    )
  })

  test("refuses a direct absolute out-of-tree dependency accepted by the local build", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const shared = join(root, "shared.ts")
    await writeFile(shared, `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from ${JSON.stringify(shared)}\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer layout is ambiguous.",
    )
  })

  test("refuses a dynamic absolute out-of-tree dependency accepted by the local build", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const shared = join(root, "shared.ts")
    await writeFile(shared, `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      `const { title } = await import(${JSON.stringify(shared)})\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer layout is ambiguous.",
    )
  })

  test("rebuilds package exports using only the emitted transfer tree", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const shared = join(root, "shared")
    const packageDirectory = join(shared, "node_modules", "fixture-pkg")
    await mkdir(join(packageDirectory, "src"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({
        name: "fixture-pkg",
        type: "module",
        exports: { ".": "./src/value.ts" },
      }),
    )
    await writeFile(
      join(packageDirectory, "src", "value.ts"),
      `export const title = "from exports"`,
    )
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "fixture-pkg"`,
    )
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectContextTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-package-exports")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })

    expect(files.map((file) => file.path)).toContain(
      "node_modules/fixture-pkg/package.json",
    )
    expect(transferredBuild.success).toBe(true)
  })

  test("rebuilds a package entry field without transferring unrelated node_modules", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const packageDirectory = join(directory, "node_modules", "entry-pkg")
    await mkdir(join(packageDirectory, "lib"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "entry-pkg", main: "./lib/value.ts" }),
    )
    await writeFile(
      join(packageDirectory, "lib", "value.ts"),
      `export const title = "from main"`,
    )
    const unrelated = join(directory, "node_modules", "unrelated-pkg")
    await mkdir(unrelated)
    await writeFile(
      join(unrelated, "package.json"),
      JSON.stringify({ name: "unrelated-pkg", main: "./index.ts" }),
    )
    await writeFile(join(unrelated, "index.ts"), `export default "unused"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "entry-pkg"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectContextTransferFiles(directory, runtime)
    const paths = files.map((file) => file.path)
    const reconstructed = join(root, "reconstructed-package-main")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })

    expect(paths).toContain("node_modules/entry-pkg/package.json")
    expect(paths).toContain("node_modules/entry-pkg/lib/value.ts")
    expect(paths.some((path) => path.includes("unrelated-pkg"))).toBe(false)
    expect(transferredBuild.success).toBe(true)
  })

  test("refuses a package manifest changed between live resolution and captured bytes", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const packageDirectory = join(directory, "node_modules", "swap-pkg")
    await mkdir(packageDirectory, { recursive: true })
    const manifest = join(packageDirectory, "package.json")
    const replacement = join(root, "swap-pkg.next.json")
    await writeFile(
      manifest,
      JSON.stringify({ name: "swap-pkg", main: "./a.ts" }),
    )
    await writeFile(join(packageDirectory, "a.ts"), `export default "A"`)
    await writeFile(join(packageDirectory, "b.ts"), `export default "B"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      `import value from "swap-pkg"\nexport default value\n`,
    )
    await writeFile(
      replacement,
      JSON.stringify({ name: "swap-pkg", main: "./b.ts" }),
    )
    const realOpen = fsPromises.open.bind(fsPromises)
    let swapped = false
    const openSpy = spyOn(fsPromises, "open").mockImplementation(
      async (path, flags, mode) => {
        const handle = await realOpen(path, flags, mode)
        if (!String(path).endsWith("/swap-pkg/a.ts") || swapped) return handle
        return new Proxy(handle, {
          get(target, property, receiver) {
            if (property === "close") {
              return async () => {
                await target.close()
                await rename(replacement, manifest)
                swapped = true
              }
            }
            const value = Reflect.get(target, property, receiver)
            return typeof value === "function" ? value.bind(target) : value
          },
        })
      },
    )

    try {
      await expect(
        collectContextTransferSnapshotInProcess(directory),
      ).rejects.toThrow("The context changed during transfer collection.")
      expect(swapped).toBe(true)
    } finally {
      openSpy.mockRestore()
    }
  })

  test("every SDK specifier stays external even when a neighboring tsconfig maps it onto disk", async () => {
    /* The live shape that once crash-looped the daemon: install-context-types
       writes a tsconfig whose `paths` map `tend/agents` to a generated .d.ts
       OUTSIDE the context directory. If a specifier is served by the runtime
       but missing from DAEMON_SDK_SPECIFIERS, the transfer graph resolves it
       through that mapping into files it can never project — and the whole
       snapshot dies as "changed". One list, all three entries, or the fence
       leaks. */
    const root = await temporaryRoot()
    const tree = join(root, "setup")
    const contexts = join(tree, "contexts")
    await mkdir(contexts, { recursive: true })
    const directory = await contextDirectory(contexts, "toolish")
    await writeFile(
      join(directory, "tend.context.ts"),
      [
        `import { defineContext, local } from "tend"`,
        `import { zellij } from "tend/terminals"`,
        `import { pi } from "tend/agents"`,
        `export default defineContext({ id: "toolish", title: "Toolish",`,
        `  machine: local({ terminal: zellij(), agent: pi() }) })`,
      ].join("\n"),
    )
    const declarations = join(tree, "types", "modules", "src", "tend")
    await mkdir(declarations, { recursive: true })
    for (const name of ["index", "terminals", "agents"]) {
      await writeFile(
        join(declarations, `${name}.d.ts`),
        `export declare const ${name}: unknown\n`,
      )
    }
    await writeFile(
      join(tree, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: {
            tend: ["./types/modules/src/tend/index.d.ts"],
            "tend/terminals": ["./types/modules/src/tend/terminals.d.ts"],
            "tend/agents": ["./types/modules/src/tend/agents.d.ts"],
          },
        },
      }),
    )

    const snapshot = await collectContextTransferSnapshotInProcess(directory)
    /* The declarations answer the editor, never the transfer: no mapped
       file crosses into the snapshot. */
    expect(
      snapshot.files.some((file) => file.path.includes(".d.ts")),
    ).toBe(false)
    expect(snapshot.files.map((file) => file.path)).toContain(
      "tend.context.ts",
    )
  })

  test("refuses an emitted tree whose successful resolver transcript selects a different captured module", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const packageDirectory = join(directory, "node_modules", "transcript-pkg")
    await mkdir(packageDirectory, { recursive: true })
    const manifest = join(packageDirectory, "package.json")
    const replacement = join(root, "transcript-pkg.next.json")
    await writeFile(
      manifest,
      JSON.stringify({ name: "transcript-pkg", main: "./a.ts" }),
    )
    await writeFile(join(packageDirectory, "a.ts"), `export default "A"`)
    await writeFile(join(packageDirectory, "b.ts"), `export default "B"`)
    await writeFile(
      join(directory, "tend.context.ts"),
      [
        `import selected from "transcript-pkg"`,
        `import captured from "./node_modules/transcript-pkg/b.ts"`,
        `export default selected + captured`,
      ].join("\n"),
    )
    await writeFile(
      replacement,
      JSON.stringify({ name: "transcript-pkg", main: "./b.ts" }),
    )
    const realOpen = fsPromises.open.bind(fsPromises)
    let swapped = false
    const openSpy = spyOn(fsPromises, "open").mockImplementation(
      async (path, flags, mode) => {
        const handle = await realOpen(path, flags, mode)
        if (!String(path).endsWith("/transcript-pkg/a.ts") || swapped) {
          return handle
        }
        return new Proxy(handle, {
          get(target, property, receiver) {
            if (property === "close") {
              return async () => {
                await target.close()
                await rename(replacement, manifest)
                swapped = true
              }
            }
            const value = Reflect.get(target, property, receiver)
            return typeof value === "function" ? value.bind(target) : value
          },
        })
      },
    )

    try {
      await expect(
        collectContextTransferSnapshotInProcess(directory),
      ).rejects.toThrow("The context changed during transfer collection.")
      expect(swapped).toBe(true)
    } finally {
      openSpy.mockRestore()
    }
  })

  test("rebuilds a bare package resolved from an ancestor using only the emitted transfer tree", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const packageDirectory = join(root, "node_modules", "ancestor-pkg")
    await mkdir(join(packageDirectory, "src"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({
        name: "ancestor-pkg",
        exports: "./src/value.ts",
      }),
    )
    await writeFile(
      join(packageDirectory, "src", "value.ts"),
      `export const title = "ancestor package"`,
    )
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "ancestor-pkg"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectContextTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-ancestor-package")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })

    expect(files.map((file) => file.path)).toContain(
      "node_modules/ancestor-pkg/package.json",
    )
    expect(transferredBuild.success).toBe(true)
  })

  test("rebuilds through nested package boundaries using only the emitted transfer tree", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(join(root, "contexts"), "workers")
    const shared = join(root, "shared-nested-boundary")
    const packageDirectory = join(shared, "node_modules", "boundary-pkg")
    await mkdir(join(packageDirectory, "nested"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({
        name: "boundary-pkg",
        type: "module",
        exports: "./entry.js",
      }),
    )
    await writeFile(
      join(packageDirectory, "entry.js"),
      `export { title } from "./nested"`,
    )
    await writeFile(
      join(packageDirectory, "nested", "package.json"),
      JSON.stringify({ main: "./value.js" }),
    )
    await writeFile(
      join(packageDirectory, "nested", "value.js"),
      `export const title = "nested boundary"`,
    )
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "boundary-pkg"`,
    )
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectContextTransferFiles(directory, runtime)
    const paths = files.map((file) => file.path)
    const reconstructed = join(root, "reconstructed-package-boundaries")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })

    expect(paths).toContain("node_modules/boundary-pkg/package.json")
    expect(paths).toContain(
      "node_modules/boundary-pkg/nested/package.json",
    )
    expect(transferredBuild.success).toBe(true)
  })

  test("preserves a linked external entry's transitive import graph", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(join(shared, "nested.ts"), `export const title = "shared"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const files = await collectContextTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "helper.ts",
      "nested.ts",
      "tend.context.ts",
    ])
    const reconstructed = join(root, "reconstructed")
    await mkdir(reconstructed)
    for (const file of files) {
      await writeFile(
        join(reconstructed, file.path),
        Buffer.from(file.contents, "base64"),
      )
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
  })

  test("refuses an external graph that collides with an in-tree logical path", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-collision")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(join(shared, "nested.ts"), `export const title = "external"`)
    await writeFile(join(directory, "nested.ts"), `export const title = "local"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)
    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer layout is ambiguous.",
    )
  })

  test("keeps independent external linked graphs with their own anchors", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const left = join(root, "left-graph")
    const right = join(root, "right-graph")
    await mkdir(left)
    await mkdir(right)
    await writeFile(
      join(left, "helper.ts"),
      `export { left } from "./left-value"`,
    )
    await writeFile(join(left, "left-value.ts"), `export const left = "left"`)
    await writeFile(
      join(right, "helper.ts"),
      `export { right } from "./right-value"`,
    )
    await writeFile(
      join(right, "right-value.ts"),
      `export const right = "right"`,
    )
    await symlink(join(left, "helper.ts"), join(directory, "left.ts"))
    await symlink(join(right, "helper.ts"), join(directory, "right.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      [
        `import { left } from "./left"`,
        `import { right } from "./right"`,
        `export default left + right`,
      ].join("\n"),
    )

    const files = await collectContextTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "left-value.ts",
      "left.ts",
      "right-value.ts",
      "right.ts",
      "tend.context.ts",
    ])
    const reconstructed = join(root, "reconstructed-independent")
    await mkdir(reconstructed)
    for (const file of files) {
      await writeFile(
        join(reconstructed, file.path),
        Buffer.from(file.contents, "base64"),
      )
    }
    const remoteBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(remoteBuild.success).toBe(true)
  })

  test("preserves a linked external graph whose sibling is itself linked", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const graph = join(root, "linked-graph")
    const dependency = join(root, "linked-dependency")
    await mkdir(graph)
    await mkdir(dependency)
    await writeFile(
      join(graph, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(
      join(dependency, "nested.ts"),
      `export const title = "linked"`,
    )
    await symlink(join(dependency, "nested.ts"), join(graph, "nested.ts"))
    await symlink(join(graph, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const files = await collectContextTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "helper.ts",
      "nested.ts",
      "tend.context.ts",
    ])
    const reconstructed = join(root, "reconstructed-linked-sibling")
    await mkdir(reconstructed)
    for (const file of files) {
      await writeFile(
        join(reconstructed, file.path),
        Buffer.from(file.contents, "base64"),
      )
    }
    const remoteBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(remoteBuild.success).toBe(true)
  })

  test("refuses an external graph whose relative layout escapes its anchor", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-escape")
    const deep = join(shared, "deep")
    await mkdir(deep, { recursive: true })
    await writeFile(
      join(deep, "helper.ts"),
      `export { title } from "../outside"`,
    )
    await writeFile(join(shared, "outside.ts"), `export const title = "safe"`)
    await symlink(join(deep, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.context.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)
    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer layout is ambiguous.",
    )
  })

  test("shares the inclusive 4,096-file budget with package graph additions", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const ordinary = Array.from({ length: 4_095 }, (_, index) =>
      join(directory, `fixture-${index.toString().padStart(4, "0")}.txt`),
    )
    for (let offset = 0; offset < ordinary.length; offset += 128) {
      await Promise.all(
        ordinary.slice(offset, offset + 128).map((path) => writeFile(path, "")),
      )
    }
    const packageDirectory = join(directory, "node_modules", "budget-pkg")
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "budget-pkg", main: "./index.ts" }),
    )
    await writeFile(join(packageDirectory, "index.ts"), "export default 1\n")

    await expect(collectContextTransferFiles(directory, runtime)).resolves.toHaveLength(
      4_096,
    )

    await writeFile(
      join(directory, "tend.context.ts"),
      `import value from "budget-pkg"\nexport default value\n`,
    )
    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer exceeds its 4,096-file or 64 MiB limit.",
    )
  }, 30_000)

  test("refuses the 64 MiB aggregate budget before retaining oversized bytes", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const oversized = join(directory, "oversized.bin")
    await writeFile(oversized, "")
    await truncate(oversized, 64 * 1024 * 1024)

    await expect(collectContextTransferFiles(directory, runtime)).rejects.toThrow(
      "The context transfer exceeds its 4,096-file or 64 MiB limit.",
    )
  })

  test("never fingerprints mixed generations from two aliases to one source", async () => {
    const root = await temporaryRoot()
    const directory = await contextDirectory(root, "workers")
    const shared = join(root, "shared-alias.ts")
    const replacement = join(root, "shared-alias.next.ts")
    const generation = (value: string) =>
      `export const value = ${JSON.stringify(value)}\n`
    await writeFile(shared, generation("B"))
    await symlink(shared, join(directory, "alias-a.ts"))
    await symlink(shared, join(directory, "alias-b.ts"))
    await writeFile(
      join(directory, "tend.context.ts"),
      [
        `import { value as left } from "./alias-a"`,
        `import { value as right } from "./alias-b"`,
        `export default left + right`,
      ].join("\n"),
    )
    const authored = await collectContextTransferSnapshot(directory, runtime)

    await writeFile(shared, generation("A"))
    const expected = await collectContextTransferSnapshot(directory, runtime)
    await writeFile(replacement, generation("B"))
    const realOpen = fsPromises.open.bind(fsPromises)
    let swapped = false
    const openSpy = spyOn(fsPromises, "open").mockImplementation(
      async (path, flags, mode) => {
        const handle = await realOpen(path, flags, mode)
        if (!String(path).endsWith("/shared-alias.ts") || swapped) return handle
        return new Proxy(handle, {
          get(target, property, receiver) {
            if (property === "close") {
              return async () => {
                await target.close()
                await rename(replacement, shared)
                swapped = true
              }
            }
            const value = Reflect.get(target, property, receiver)
            return typeof value === "function" ? value.bind(target) : value
          },
        })
      },
    )

    try {
      const hybrid = await collectContextTransferSnapshotInProcess(directory)
      expect(swapped).toBe(true)
      expect(hybrid.fingerprint).toEqual(expected.fingerprint)
      expect(hybrid.transferDigest).toBe(expected.transferDigest)
      expect(hybrid.fingerprint).not.toEqual(authored.fingerprint)
      expect(
        hybrid.files
          .filter((file) => file.path.startsWith("alias-"))
          .map((file) => Buffer.from(file.contents, "base64").toString()),
      ).toEqual([generation("A"), generation("A")])
    } finally {
      openSpy.mockRestore()
    }
  })
})
