import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, test } from "bun:test"
import {
  chmod,
  mkdir,
  open,
  rename,
  rm,
  symlink,
  truncate,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises"
import { dirname, join } from "node:path"

import {
  collectCarriedTree,
  fingerprintCarriedTree,
  parseCarryManifest,
  StationSourceFailure,
  collectStationTransferSnapshotInProcess,
  discoverStationDirectoriesIn,
  discoverStationDirectories,
  wholeTreePathIdentity,
  type TransferFilesystem,
} from "./station-discovery"
import { buildStationViewModule } from "./station-view"
import { collectTestTransferFiles, collectTestTransferSnapshot, testFingerprinter } from "../test-support/test-daemon"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporaryRoot = () => temporary.create("tend-stations-")

const temporary = temporaryDirectories()


const swapOnClose = (matches: (path: string) => boolean, onClose: () => Promise<void>): TransferFilesystem => ({
  open: (async (path: Parameters<typeof open>[0], flags?: Parameters<typeof open>[1], mode?: Parameters<typeof open>[2]) => {
    const handle = await open(path, flags, mode)
    if (!matches(String(path))) return handle
    return new Proxy(handle, {
      get(target, property, receiver) {
        if (property === "close") {
          return async () => {
            await target.close()
            await onClose()
          }
        }
        const value = Reflect.get(target, property, receiver)
        return typeof value === "function" ? value.bind(target) : value
      },
    })
  }) as typeof open,
})

const stationDirectory = async (root: string, name: string) => {
  const directory = join(root, name)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.station.ts"), `// ${name}\n`)
  return directory
}

describe("discoverStationDirectoriesIn", () => {
  test("finds direct child directories holding a tend.station.ts, sorted", async () => {
    const root = await temporaryRoot()
    await stationDirectory(root, "workers")
    await stationDirectory(root, "planner")
    await mkdir(join(root, "no-entry"), { recursive: true })
    await writeFile(join(root, "a-file.ts"), "// not a directory\n")
    const found = await discoverStationDirectoriesIn(root)
    expect(found.map((directory) => directory.name)).toEqual([
      "planner",
      "workers",
    ])
  })

  test("the old tend.station.ts entry still loads by its own path", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    expect(await discoverStationDirectoriesIn(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("a pre-rename tend.context.ts entry still loads by its own path", async () => {
    const root = await temporaryRoot()
    const directory = join(root, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "tend.context.ts"), "// workers\n")
    expect(await discoverStationDirectoriesIn(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.context.ts"),
        origin: "written",
      },
    ])
  })

  test("a directory holding both entry names refuses, naming the pair to keep one", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    await writeFile(join(directory, "tend.context.ts"), "// both\n")
    expect(await discoverStationDirectoriesIn(root)).toEqual([
      {
        name: "workers",
        directory,
        entryPath: join(directory, "tend.station.ts"),
        origin: "written",
        failure: `${directory} holds both tend.station.ts and tend.context.ts — keep one.`,
      },
    ])
  })

  test("discovers a direct station-directory symlink by its board name", async () => {
    const root = await temporaryRoot()
    const stations = join(root, "stations")
    const source = await stationDirectory(join(root, "versioned"), "planner")
    await mkdir(stations)
    await symlink(source, join(stations, "planner"))

    expect(await discoverStationDirectoriesIn(stations)).toEqual([
      {
        name: "planner",
        directory: join(stations, "planner"),
        entryPath: join(stations, "planner", "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("one level deep — a nested station dir is not discovered", async () => {
    const root = await temporaryRoot()
    await stationDirectory(root, "outer")
    await stationDirectory(join(root, "outer"), "inner")
    const found = await discoverStationDirectoriesIn(root)
    expect(found.map((directory) => directory.name)).toEqual(["outer"])
  })

  test("dot-directories and .bak directories are skipped whole", async () => {
    const root = await temporaryRoot()
    await stationDirectory(root, ".hidden")
    await stationDirectory(root, "old.bak")
    await stationDirectory(root, "live")
    const found = await discoverStationDirectoriesIn(root)
    expect(found.map((directory) => directory.name)).toEqual(["live"])
  })

  test("a missing root answers no stations — first boot has nothing yet", async () => {
    const root = join(await temporaryRoot(), "never-created")
    expect(await discoverStationDirectoriesIn(root)).toEqual([])
  })

  test("an unreadable root is a loud failure, never an empty board", async () => {
    const root = await temporaryRoot()
    await stationDirectory(root, "live")
    await chmod(root, 0o000)
    try {
      await expect(discoverStationDirectoriesIn(root)).rejects.toThrow()
    } finally {
      await chmod(root, 0o755)
    }
  })
})

describe("stations from two roots", () => {
  test("a name in both roots answers once — the user's directory, origin written", async () => {
    const root = await temporaryRoot()
    const stationsRoot = join(root, "stations")
    const nativeRoot = join(root, "native")
    const written = await stationDirectory(stationsRoot, "planner")
    await stationDirectory(nativeRoot, "planner")
    const found = await discoverStationDirectories({
      stationsRoot,
      nativeStationsRoot: nativeRoot,
    })
    expect(found).toEqual([
      {
        name: "planner",
        directory: written,
        entryPath: join(written, "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("a native root missing on disk answers only the written names", async () => {
    const root = await temporaryRoot()
    const stationsRoot = join(root, "stations")
    const written = await stationDirectory(stationsRoot, "planner")
    const found = await discoverStationDirectories({
      stationsRoot,
      nativeStationsRoot: join(root, "never-created"),
    })
    expect(found).toEqual([
      {
        name: "planner",
        directory: written,
        entryPath: join(written, "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("a native-only name answers origin native, composed beside source and overlay", async () => {
    const root = await temporaryRoot()
    const stationsRoot = join(root, "stations")
    const nativeRoot = join(root, "native")
    const composedRoot = join(root, "state", "stations")
    await stationDirectory(stationsRoot, "planner")
    const browser = await stationDirectory(nativeRoot, "browser")
    const found = await discoverStationDirectories({
      stationsRoot,
      nativeStationsRoot: nativeRoot,
      composedStationsRoot: composedRoot,
    })
    expect(found).toEqual([
      {
        name: "browser",
        directory: join(composedRoot, "browser"),
        entryPath: join(composedRoot, "browser", "tend.station.ts"),
        origin: "native",
        source: browser,
        overlay: join(stationsRoot, "browser"),
      },
      {
        name: "planner",
        directory: join(stationsRoot, "planner"),
        entryPath: join(stationsRoot, "planner", "tend.station.ts"),
        origin: "written",
      },
    ])
  })

  test("an overlay holding no entry does not shadow the native it belongs to", async () => {
    const root = await temporaryRoot()
    const stationsRoot = join(root, "stations")
    const nativeRoot = join(root, "native")
    const composedRoot = join(root, "state", "stations")
    const browser = await stationDirectory(nativeRoot, "browser")
    const overlay = join(stationsRoot, "browser")
    await mkdir(overlay, { recursive: true })
    await writeFile(join(overlay, "settings.json"), "{}")
    const found = await discoverStationDirectories({
      stationsRoot,
      nativeStationsRoot: nativeRoot,
      composedStationsRoot: composedRoot,
    })
    expect(found).toEqual([
      {
        name: "browser",
        directory: join(composedRoot, "browser"),
        entryPath: join(composedRoot, "browser", "tend.station.ts"),
        origin: "native",
        source: browser,
        overlay,
      },
    ])
  })
})

describe("the directory fingerprinter", () => {
  test("whole-tree logical identities use stable separators on every platform", () => {
    expect(wholeTreePathIdentity("lib\\nested\\helper.ts")).toBe(
      "lib/nested/helper.ts",
    )
  })

  test("the fingerprint is stable while nothing changes", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const first = await fingerprint(directory)
    const second = await fingerprint(directory)
    expect(second.whole).toBe(first.whole)
    expect(second.activation).toBe(first.activation)
  })

  test("a view-only external transitive edit changes whole and the built module, never activation", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    const beforeSource = await buildStationViewModule(viewPath)
    await writeFile(nested, `export const label = "two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildStationViewModule(viewPath)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
    expect(beforeSource).toContain("one")
    expect(afterSource).toContain("two")
    expect(afterSource).not.toBe(beforeSource)
  })

  test("a symlinked station directory shares the ui root its view builds against", async () => {
    const root = await temporaryRoot()
    const stations = join(root, "stations")
    const source = await stationDirectory(
      join(root, "elsewhere", "versions"),
      "planner",
    )
    await mkdir(stations)
    await symlink(source, join(stations, "planner"))
    const directory = join(stations, "planner")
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

    const beforeSource = await buildStationViewModule(viewPath)
    const before = await collectStationTransferSnapshotInProcess(directory)
    await writeFile(button, `export const Button = () => "two"`)
    const afterSource = await buildStationViewModule(viewPath)
    const after = await collectStationTransferSnapshotInProcess(directory)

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
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-view-directory")
    await mkdir(shared)
    const helper = join(shared, "helper.ts")
    await writeFile(helper, `export const label = "one"`)
    await symlink(shared, join(directory, "view-lib"))
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "./view-lib/helper"\nexport default () => label`,
    )
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    await writeFile(helper, `export const label = "two"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a browser-conditional package edge fingerprints the bytes the view bundle uses", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    const beforeSource = await buildStationViewModule(
      join(directory, "tend.view.tsx"),
    )
    await writeFile(browser, `export const label = "browser-two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildStationViewModule(
      join(directory, "tend.view.tsx"),
    )

    expect(beforeSource).toContain("browser-one")
    expect(afterSource).toContain("browser-two")
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a legacy browser-field package edge fingerprints the browser replacement", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    const beforeSource = await buildStationViewModule(
      join(directory, "tend.view.tsx"),
    )
    await writeFile(browser, `export const label = "browser-two"`)
    const after = await fingerprint(directory)
    const afterSource = await buildStationViewModule(
      join(directory, "tend.view.tsx"),
    )

    expect(beforeSource).toContain("browser-one")
    expect(afterSource).toContain("browser-two")
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("same-byte view dependency retargeting preserves its physical identity in whole", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    await unlink(link)
    await symlink(second, link)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a view-only external cycle and dangling-restored edge remain finite and participate in whole", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
    const fingerprint = testFingerprinter(runtime)

    const present = await fingerprint(directory)
    await unlink(value)
    const dangling = await fingerprint(directory)
    await writeFile(value, `export const label = "restored"`)
    const restored = await fingerprint(directory)

    expect(dangling.whole).not.toBe(present.whole)
    expect(restored.whole).not.toBe(dangling.whole)
    expect(dangling.activation).toBe(present.activation)
    expect(restored.activation).toBe(present.activation)
  }, 30_000)

  test("an edited file changes both fingerprints", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.station.ts"), "// changed\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an imported symbolic link hashes its external target's content", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "v1"`)
    await symlink(external, join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await writeFile(external, `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an unused file alias to an imported target changes only the whole fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "shared"`)
    await symlink(external, join(directory, "a.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./a"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await symlink(external, join(directory, "z.ts"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("an unused directory alias to an imported target changes only the whole fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-directory")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "shared"`)
    await symlink(shared, join(directory, "a-lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./a-lib/helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await symlink(shared, join(directory, "z-unused-lib"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("two imported aliases keep their identities when an unused third alias is added", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const external = join(root, "shared-helper.ts")
    await writeFile(external, `export const title = "shared"`)
    await symlink(external, join(directory, "a.ts"))
    await symlink(external, join(directory, "b.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      [
        `import { title as a } from "./a"`,
        `import { title as b } from "./b"`,
        `export default a + b`,
      ].join("\n"),
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await symlink(external, join(directory, "z.ts"))
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("retargeting the imported alias changes activation even when target bytes match", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const first = join(root, "first-helper.ts")
    const second = join(root, "second-helper.ts")
    const identical = `export const title = "same bytes"`
    await writeFile(first, identical)
    await writeFile(second, identical)
    const alias = join(directory, "helper.ts")
    await symlink(first, alias)
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await unlink(alias)
    await symlink(second, alias)
    const after = await fingerprint(directory)

    expect(after.activation).not.toBe(before.activation)
  })

  test("an in-tree same-byte imported retarget changes the whole pair", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const first = join(directory, "first-helper.ts")
    const second = join(directory, "second-helper.ts")
    const identical = `export const title = "same bytes"`
    await writeFile(first, identical)
    await writeFile(second, identical)
    const alias = join(directory, "helper.ts")
    await symlink(first, alias)
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await unlink(alias)
    await symlink(second, alias)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external linked entry dependency includes its transitive sibling", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(join(shared, "nested.ts"), `export const title = "v1"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await writeFile(join(shared, "nested.ts"), `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("nested external directories in a linked entry graph are fingerprinted", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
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
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await unlink(link)
    await symlink(join(second, "helper.ts"), link)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external import cycle is finite and every reached file participates", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-cycle")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `import "./cycle"\nexport const title = "helper"`,
    )
    await writeFile(join(shared, "cycle.ts"), `import "./helper"\n// v1`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await writeFile(join(shared, "cycle.ts"), `import "./helper"\n// v2`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("an external graph's dangling and restored transitions change the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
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
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "v1"`)
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./lib/helper"\nexport default title\n`,
    )
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await writeFile(join(shared, "helper.ts"), `export const title = "v2"`)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("a symbolic-link directory cycle is walked once by real path", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const nested = join(directory, "lib")
    await mkdir(nested)
    await writeFile(join(nested, "helper.ts"), "// v1\n")
    await symlink(directory, join(nested, "back-to-station"))
    const fingerprint = testFingerprinter(runtime)

    const before = await fingerprint(directory)
    await writeFile(join(nested, "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
  })

  test("a dangling symbolic link is skipped like a missing file", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await symlink(join(root, "missing.ts"), join(directory, "dangling.ts"))
    const after = await fingerprint(directory)

    expect(after).toEqual(before)
  })

  test("a tend.view.tsx edit changes the whole fingerprint, not the activation one", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    await writeFile(join(directory, "tend.view.tsx"), "// view v1\n")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.view.tsx"), "// view v2\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).toBe(before.activation)
  })

  test("a helper imported only by the view rebundles without reactivating", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { headline } from "./view-helper"\nexport default () => headline`,
    )
    await writeFile(
      join(directory, "view-helper.ts"),
      `export const headline = "v1"`,
    )
    const fingerprint = testFingerprinter(runtime)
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
    const directory = await stationDirectory(root, "workers")
    await writeFile(
      join(directory, "tend.station.ts"),
      `import "./entry-helper"\n`,
    )
    await writeFile(join(directory, "entry-helper.ts"), `globalThis.mark = "v1"`)
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "entry-helper.ts"), `globalThis.mark = "v2"`)
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("dot-files and .bak names do not participate", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, ".DS_Store"), "junk")
    await writeFile(join(directory, "tend.station.ts.bak"), "old copy")
    await mkdir(join(directory, ".git"), { recursive: true })
    await writeFile(join(directory, ".git", "HEAD"), "ref")
    await mkdir(join(directory, "drafts.bak"), { recursive: true })
    await writeFile(join(directory, "drafts.bak", "x.ts"), "draft")
    const after = await fingerprint(directory)
    expect(after.whole).toBe(before.whole)
  })

  test("every plain file counts, not just source files", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "notes.md"), "the plan\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })

  test("nested files participate — the hash walks the whole tree", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    await mkdir(join(directory, "lib"), { recursive: true })
    await writeFile(join(directory, "lib", "helper.ts"), "// v1\n")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "lib", "helper.ts"), "// v2\n")
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })

  test("a same-size same-content rewrite with a fresh timestamp keeps the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await writeFile(join(directory, "tend.station.ts"), "// workers\n")
    await utimes(join(directory, "tend.station.ts"), new Date(), new Date())
    const after = await fingerprint(directory)
    expect(after.whole).toBe(before.whole)
  })

  test("a same-size byte change with the original mtime changes both fingerprints", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const entry = join(directory, "tend.station.ts")
    const fixedTime = new Date("2026-01-02T03:04:05.000Z")
    await writeFile(entry, `export default "one"\n`)
    await utimes(entry, fixedTime, fixedTime)
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)

    await writeFile(entry, `export default "two"\n`)
    await utimes(entry, fixedTime, fixedTime)
    const after = await fingerprint(directory)

    expect(after.whole).not.toBe(before.whole)
    expect(after.activation).not.toBe(before.activation)
  })

  test("a removed file changes the fingerprint", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    await writeFile(join(directory, "extra.ts"), "// extra\n")
    const fingerprint = testFingerprinter(runtime)
    const before = await fingerprint(directory)
    await rm(join(directory, "extra.ts"))
    const after = await fingerprint(directory)
    expect(after.whole).not.toBe(before.whole)
  })
})

describe("station transfer files", () => {
  test("collects the complete logical tree, flattening external links and cutting cycles", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const external = join(root, "external")
    await mkdir(external)
    await writeFile(join(external, "helper.ts"), "export const value = 7\n")
    await symlink(external, join(directory, "lib"))
    await symlink(directory, join(external, "cycle"))
    await writeFile(join(directory, "notes.md"), "notes\n")
    await writeFile(join(directory, ".secret"), "skip\n")

    const files = await collectTestTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "lib/helper.ts",
      "notes.md",
      "tend.station.ts",
    ])
    expect(
      Buffer.from(files[0]!.contents, "base64").toString("utf8"),
    ).toBe("export const value = 7\n")
  })

  test("collects a JSON dependency through a linked external library", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(join(shared, "selection.json"), `{"mode":"work"}\n`)
    await writeFile(
      join(shared, "helper.ts"),
      `import selection from "./selection.json"\nexport const mode = selection.mode\n`,
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { mode } from "./lib/helper"\nexport default mode\n`,
    )

    const snapshot = await collectTestTransferSnapshot(directory, runtime)

    expect(
      Buffer.from(
        snapshot.files.find((file) => file.path === "lib/selection.json")!
          .contents,
        "base64",
      ).toString("utf8"),
    ).toBe(`{"mode":"work"}\n`)
  })

  test("rebuilds sibling modules imported beneath a declared linked directory", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-lib")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(join(shared, "rules-engine"), { recursive: true })
    await writeFile(join(shared, "package.json"), JSON.stringify({ type: "module" }))
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      `import { decision } from "../rules-engine/decision"\nexport const result = () => decision()\n`,
    )
    await writeFile(
      join(shared, "rules-engine", "decision.ts"),
      `export const decision = () => "linked sibling"\n`,
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/lanes/memory"\nexport default result\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-linked-directory")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default()).toBe("linked sibling")
  })

  test("keeps an ancestor bare package inside its own boundary when a linked directory imports it", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared")
    const packageDirectory = join(root, "node_modules", "fixture-pkg")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "fixture-pkg", exports: { ".": "./index.ts" } }),
    )
    await writeFile(join(packageDirectory, "index.ts"), `export { result } from "./nested"\n`)
    await writeFile(join(packageDirectory, "nested.ts"), `export const result = "bare package"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      `export { result } from "fixture-pkg"\n`,
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/lanes/memory"\nexport default result\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    expect(files.map((file) => file.path)).toContain("node_modules/fixture-pkg/package.json")
    const reconstructed = join(root, "reconstructed-bare-package")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default).toBe("bare package")
  })

  test("rebuilds a package physically inside the linked directory root", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    const packageDirectory = join(shared, "node_modules", "fixture-pkg")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(join(packageDirectory, "src"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "fixture-pkg", main: "./src/value.ts" }),
    )
    await writeFile(join(packageDirectory, "src", "value.ts"), `export const value = "inside root"\n`)
    await writeFile(join(shared, "lanes", "memory.ts"), `export { value } from "fixture-pkg"\n`)
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/lanes/memory"\nexport default value\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-in-root-package")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default).toBe("inside root")
  })

  test("refuses a linked directory retargeted after its files were captured", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const first = join(root, "first")
    const second = join(root, "second")
    for (const source of [first, second]) {
      const packageDirectory = join(source, "node_modules", "fixture-pkg")
      await mkdir(packageDirectory, { recursive: true })
      await writeFile(
        join(packageDirectory, "package.json"),
        JSON.stringify({ name: "fixture-pkg", exports: { ".": "./index.ts" } }),
      )
      await writeFile(join(packageDirectory, "index.ts"), `export const value = "same"\n`)
      await writeFile(join(source, "memory.ts"), `export { value } from "fixture-pkg"\n`)
    }
    const link = join(directory, "lib")
    await symlink(first, link)
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/memory"\nexport default value\n`,
    )
    let swapped = false
    const swapping = swapOnClose(
      (path) => path.endsWith("/first/node_modules/fixture-pkg/index.ts") && !swapped,
      async () => {
        await unlink(link)
        await symlink(second, link)
        swapped = true
      },
    )

    await expect(collectStationTransferSnapshotInProcess(directory, swapping)).rejects.toThrow(
      "The station changed during transfer collection.",
    )
    expect(swapped).toBe(true)
  })

  test("refuses a linked directory's bare package from an unadmitted sibling tree", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "workspace", "shared")
    const packageDirectory = join(root, "workspace", "node_modules", "fixture-pkg")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "fixture-pkg", exports: { ".": "./index.ts" } }),
    )
    await writeFile(join(packageDirectory, "index.ts"), `export const value = "ambient"\n`)
    await writeFile(join(shared, "lanes", "memory.ts"), `export { value } from "fixture-pkg"\n`)
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/lanes/memory"\nexport default value\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a relative escape to a package already admitted by a bare import", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared")
    const packageDirectory = join(root, "node_modules", "fixture-pkg")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "fixture-pkg", exports: { ".": "./index.ts" } }),
    )
    await writeFile(join(packageDirectory, "index.ts"), `export const value = "package"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      [
        `import { value as bare } from "fixture-pkg"`,
        `import { value as escaped } from "../../node_modules/fixture-pkg/index"`,
        `export default bare + escaped`,
      ].join("\n"),
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import value from "./lib/lanes/memory"\nexport default value\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a relative directory import of a separately admitted package", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared")
    const packageDirectory = join(root, "node_modules", "fixture-pkg")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(join(packageDirectory, "src"), { recursive: true })
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "fixture-pkg", main: "./src/value.ts" }),
    )
    await writeFile(join(packageDirectory, "src", "value.ts"), `export const value = "package"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      [
        `import { value as bare } from "fixture-pkg"`,
        `import { value as escaped } from "../../node_modules/fixture-pkg"`,
        `export default bare + escaped`,
      ].join("\n"),
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import value from "./lib/lanes/memory"\nexport default value\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)
    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("keeps carried UI in its own boundary when a linked view directory imports it", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await mkdir(join(root, "ui"))
    await writeFile(join(root, "ui", "button.tsx"), `export const Button = () => "shared button"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      `import { Button } from "@ui/button"\nexport const label = Button()\n`,
    )
    await symlink(shared, join(directory, "view-lib"))
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { label } from "./view-lib/lanes/memory"\nexport default () => label\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    expect(files.map((file) => file.path)).toContain(".tend-ui/button.tsx")
    const reconstructed = join(root, "reconstructed-linked-view")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await buildStationViewModule(join(reconstructed, "tend.view.tsx"))
    expect(built).toContain("shared button")
  })

  test("uses a nested declared directory link as its own source boundary", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const outer = join(root, "outer")
    const inner = join(root, "inner")
    await mkdir(outer)
    await mkdir(join(inner, "lanes"), { recursive: true })
    await writeFile(join(inner, "decision.ts"), `export const result = "nested link"\n`)
    await writeFile(
      join(inner, "lanes", "memory.ts"),
      `export { result } from "../decision"\n`,
    )
    await symlink(inner, join(outer, "nested"))
    await symlink(outer, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/nested/lanes/memory"\nexport default result\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-nested-link")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default).toBe("nested link")
  })

  test("lets a declared nested directory link carry its own relative imports", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const outer = join(root, "outer")
    const inner = join(root, "inner")
    await mkdir(outer)
    await mkdir(join(inner, "lanes"), { recursive: true })
    await writeFile(join(inner, "decision.ts"), `export const result = "nested link"\n`)
    await writeFile(
      join(inner, "lanes", "memory.ts"),
      `export { result } from "../decision"\n`,
    )
    await symlink(inner, join(outer, "nested"))
    await writeFile(join(outer, "entry.ts"), `export { result } from "./nested/lanes/memory"\n`)
    await symlink(outer, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/entry"\nexport default result\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-nested-import")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default).toBe("nested link")
  })

  test("refuses a nested linked directory escaping to its enclosing root", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const outer = join(root, "outer")
    const inner = join(outer, ".inner")
    await mkdir(join(inner, "lanes"), { recursive: true })
    await writeFile(join(outer, "outside.ts"), `export const result = "outside"\n`)
    await writeFile(
      join(inner, "lanes", "memory.ts"),
      `export { result } from "../../outside"\n`,
    )
    await symlink(inner, join(outer, "nested"))
    await symlink(outer, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/nested/lanes/memory"\nexport default result\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a directory module's relative edge to a file linked outside its physical root", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await writeFile(join(root, "private.ts"), `export const value = "outside"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      `export { value } from "../alias"\n`,
    )
    await symlink(join(root, "private.ts"), join(shared, "alias.ts"))
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/lanes/memory"\nexport default value\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("keeps a file alias inside a linked directory on its own narrow scope", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    const alias = join(shared, "dir", "alias")
    await mkdir(alias, { recursive: true })
    await mkdir(join(shared, "lanes"))
    await writeFile(join(shared, "sibling.ts"), `export const value = "inside root"\n`)
    await writeFile(join(shared, "lanes", ".anchor.ts"), `export { value } from "../sibling"\n`)
    await symlink(join(shared, "lanes", ".anchor.ts"), join(alias, "entry.ts"))
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/dir/alias/entry"\nexport default value\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("preserves a file alias's sibling graph without widening its directory scope", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    const alias = join(shared, "dir", "alias")
    await mkdir(alias, { recursive: true })
    await writeFile(join(shared, "sibling.ts"), `export const value = "file sibling"\n`)
    await writeFile(join(shared, ".anchor.ts"), `export { value } from "./sibling"\n`)
    await symlink(join(shared, ".anchor.ts"), join(alias, "entry.ts"))
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/dir/alias/entry"\nexport default value\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-file-alias")
    await mkdir(reconstructed)
    for (const file of files) {
      const destination = join(reconstructed, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
    const bundle = await built.outputs[0]!.text()
    const loaded = await import(
      `data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`,
    )
    expect(loaded.default).toBe("file sibling")
  })

  test("refuses an in-directory file alias whose physical import escapes the linked root", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared")
    const alias = join(shared, "dir", "alias")
    await mkdir(alias, { recursive: true })
    await writeFile(join(root, "private.ts"), `export const value = "outside"\n`)
    await writeFile(join(shared, ".anchor.ts"), `export { value } from "../private"\n`)
    await symlink(join(shared, ".anchor.ts"), join(alias, "entry.ts"))
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { value } from "./lib/dir/alias/entry"\nexport default value\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a linked directory import escaping beyond its declared root", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-lib")
    await mkdir(join(shared, "lanes"), { recursive: true })
    await writeFile(join(root, "outside.ts"), `export const result = "outside"\n`)
    await writeFile(
      join(shared, "lanes", "memory.ts"),
      `export { result } from "../../outside"\n`,
    )
    await symlink(shared, join(directory, "lib"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./lib/lanes/memory"\nexport default result\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("keeps independently linked directories from admitting each other's parents", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(join(shared, "left", "lanes"), { recursive: true })
    await mkdir(join(shared, "right"), { recursive: true })
    await writeFile(
      join(shared, "left", "lanes", "memory.ts"),
      `export { result } from "../../right/decision"\n`,
    )
    await writeFile(
      join(shared, "right", "decision.ts"),
      `export const result = "right"\n`,
    )
    await symlink(join(shared, "left"), join(directory, "left"))
    await symlink(join(shared, "right"), join(directory, "right"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { result } from "./left/lanes/memory"\nexport default result\n`,
    )

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a direct out-of-tree relative dependency instead of emitting an incomplete transfer", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "stations", "shared")
    await mkdir(shared)
    await writeFile(join(shared, "helper.ts"), `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "../shared/helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      'The station "workers" cannot be transferred: "tend.station.ts" imports "../shared/helper", which resolves outside that station. Use an in-station path such as "./lib/...".',
    )
  })

  test("refuses a direct absolute out-of-tree dependency accepted by the local build", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared.ts")
    await writeFile(shared, `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from ${JSON.stringify(shared)}\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("refuses a dynamic absolute out-of-tree dependency accepted by the local build", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const shared = join(root, "shared.ts")
    await writeFile(shared, `export const title = "shared"`)
    await writeFile(
      join(directory, "tend.station.ts"),
      `const { title } = await import(${JSON.stringify(shared)})\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("rebuilds package exports using only the emitted transfer tree", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-package-exports")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })

    expect(files.map((file) => file.path)).toContain(
      "node_modules/fixture-pkg/package.json",
    )
    expect(transferredBuild.success).toBe(true)
  })

  test("rebuilds an ancestor-installed package with relative imports across its directories", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
    const packageDirectory = join(root, "stations", "node_modules", "ancestor-pkg")
    await mkdir(join(packageDirectory, "lib"), { recursive: true })
    await writeFile(join(packageDirectory, "package.json"), JSON.stringify({
      name: "ancestor-pkg", type: "module", exports: { ".": "./lib/value.ts" },
    }))
    await writeFile(join(packageDirectory, "facts.json"), '{"title":"from ancestor package"}')
    await writeFile(join(packageDirectory, "lib/value.ts"), 'import facts from "../facts.json"; export const title = facts.title')
    await writeFile(join(directory, "tend.station.ts"), 'import { title } from "ancestor-pkg"; export default title')
    const files = await collectTestTransferFiles(directory, runtime)
    expect(files.map(file => file.path)).toEqual(expect.arrayContaining([
      "node_modules/ancestor-pkg/package.json", "node_modules/ancestor-pkg/facts.json", "node_modules/ancestor-pkg/lib/value.ts",
    ]))
    const reconstructed = join(root, "reconstructed-ancestor-package")
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const rebuilt = await Bun.build({ entrypoints: [join(reconstructed, "tend.station.ts")], format: "esm", target: "bun", throw: false })
    expect(rebuilt.success).toBe(true)
  })

  test("rebuilds a package entry field without transferring unrelated node_modules", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "entry-pkg"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectTestTransferFiles(directory, runtime)
    const paths = files.map((file) => file.path)
    const reconstructed = join(root, "reconstructed-package-main")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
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
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import value from "swap-pkg"\nexport default value\n`,
    )
    await writeFile(
      replacement,
      JSON.stringify({ name: "swap-pkg", main: "./b.ts" }),
    )
    let swapped = false
    const swapping = swapOnClose((path) => path.endsWith("/swap-pkg/a.ts") && !swapped, async () => {
      await rename(replacement, manifest)
      swapped = true
    })

    await expect(
      collectStationTransferSnapshotInProcess(directory, swapping),
    ).rejects.toThrow("The station changed during transfer collection.")
    expect(swapped).toBe(true)
  })

  test("every SDK specifier stays external even when a neighboring tsconfig maps it onto disk", async () => {
    const root = await temporaryRoot()
    const tree = join(root, "setup")
    const stations = join(tree, "stations")
    await mkdir(stations, { recursive: true })
    const directory = await stationDirectory(stations, "toolish")
    await writeFile(
      join(directory, "tend.station.ts"),
      [
        `import { defineStation, local } from "tend"`,
        `import { zellij } from "tend/terminals"`,
        `import { pi } from "tend/agents"`,
        `export default defineStation({ id: "toolish", title: "Toolish",`,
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

    const snapshot = await collectStationTransferSnapshotInProcess(directory)
    expect(
      snapshot.files.some((file) => file.path.includes(".d.ts")),
    ).toBe(false)
    expect(snapshot.files.map((file) => file.path)).toContain(
      "tend.station.ts",
    )
  })

  test("refuses an emitted tree whose successful resolver transcript selects a different captured module", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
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
    let swapped = false
    const swapping = swapOnClose((path) => path.endsWith("/transcript-pkg/a.ts") && !swapped, async () => {
      await rename(replacement, manifest)
      swapped = true
    })

    await expect(
      collectStationTransferSnapshotInProcess(directory, swapping),
    ).rejects.toThrow("The station changed during transfer collection.")
    expect(swapped).toBe(true)
  })

  test("rebuilds a bare package resolved from an ancestor using only the emitted transfer tree", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "ancestor-pkg"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectTestTransferFiles(directory, runtime)
    const reconstructed = join(root, "reconstructed-ancestor-package")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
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
    const directory = await stationDirectory(join(root, "stations"), "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)

    const files = await collectTestTransferFiles(directory, runtime)
    const paths = files.map((file) => file.path)
    const reconstructed = join(root, "reconstructed-package-boundaries")
    await mkdir(reconstructed)
    for (const file of files) {
      const target = join(reconstructed, file.path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(file.contents, "base64"))
    }
    const transferredBuild = await Bun.build({
      entrypoints: [join(reconstructed, "tend.station.ts")],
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
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared")
    await mkdir(shared)
    await writeFile(
      join(shared, "helper.ts"),
      `export { title } from "./nested"`,
    )
    await writeFile(join(shared, "nested.ts"), `export const title = "shared"`)
    await symlink(join(shared, "helper.ts"), join(directory, "helper.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "helper.ts",
      "nested.ts",
      "tend.station.ts",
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
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(built.success).toBe(true)
  })

  test("refuses an external graph that collides with an in-tree logical path", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)
    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("keeps independent external linked graphs with their own anchors", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      [
        `import { left } from "./left"`,
        `import { right } from "./right"`,
        `export default left + right`,
      ].join("\n"),
    )

    const files = await collectTestTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "left-value.ts",
      "left.ts",
      "right-value.ts",
      "right.ts",
      "tend.station.ts",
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
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(remoteBuild.success).toBe(true)
  })

  test("preserves a linked external graph whose sibling is itself linked", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const files = await collectTestTransferFiles(directory, runtime)

    expect(files.map((file) => file.path)).toEqual([
      "helper.ts",
      "nested.ts",
      "tend.station.ts",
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
      entrypoints: [join(reconstructed, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(remoteBuild.success).toBe(true)
  })

  test("refuses an external graph whose relative layout escapes its anchor", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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
      join(directory, "tend.station.ts"),
      `import { title } from "./helper"\nexport default title\n`,
    )

    const localBuild = await Bun.build({
      entrypoints: [join(directory, "tend.station.ts")],
      format: "esm",
      target: "bun",
      throw: false,
    })
    expect(localBuild.success).toBe(true)
    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer layout is ambiguous.",
    )
  })

  test("shares the inclusive 4,096-file budget with package graph additions", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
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

    await expect(collectTestTransferFiles(directory, runtime)).resolves.toHaveLength(
      4_096,
    )

    await writeFile(
      join(directory, "tend.station.ts"),
      `import value from "budget-pkg"\nexport default value\n`,
    )
    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer exceeds its 4,096-file or 64 MiB limit.",
    )
  }, 30_000)

  test("refuses the 64 MiB aggregate budget before retaining oversized bytes", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const oversized = join(directory, "oversized.bin")
    await writeFile(oversized, "")
    await truncate(oversized, 64 * 1024 * 1024)

    await expect(collectTestTransferFiles(directory, runtime)).rejects.toThrow(
      "The station transfer exceeds its 4,096-file or 64 MiB limit.",
    )
  })

  test("never fingerprints mixed generations from two aliases to one source", async () => {
    const root = await temporaryRoot()
    const directory = await stationDirectory(root, "workers")
    const shared = join(root, "shared-alias.ts")
    const replacement = join(root, "shared-alias.next.ts")
    const generation = (value: string) =>
      `export const value = ${JSON.stringify(value)}\n`
    await writeFile(shared, generation("B"))
    await symlink(shared, join(directory, "alias-a.ts"))
    await symlink(shared, join(directory, "alias-b.ts"))
    await writeFile(
      join(directory, "tend.station.ts"),
      [
        `import { value as left } from "./alias-a"`,
        `import { value as right } from "./alias-b"`,
        `export default left + right`,
      ].join("\n"),
    )
    const authored = await collectTestTransferSnapshot(directory, runtime)

    await writeFile(shared, generation("A"))
    const expected = await collectTestTransferSnapshot(directory, runtime)
    await writeFile(replacement, generation("B"))
    let swapped = false
    const swapping = swapOnClose((path) => path.endsWith("/shared-alias.ts") && !swapped, async () => {
      await rename(replacement, shared)
      swapped = true
    })

    const hybrid = await collectStationTransferSnapshotInProcess(directory, swapping)
    expect(swapped).toBe(true)
    expect(hybrid.fingerprint).toEqual(expected.fingerprint)
    expect(hybrid.transferDigest).toBe(expected.transferDigest)
    expect(hybrid.fingerprint).not.toEqual(authored.fingerprint)
    expect(
      hybrid.files
        .filter((file) => file.path.startsWith("alias-"))
        .map((file) => Buffer.from(file.contents, "base64").toString()),
    ).toEqual([generation("A"), generation("A")])
  })
})

describe("carried trees", () => {
  const countingSha256 = () => {
    const counter = { calls: 0, hash: (bytes: Uint8Array): string => {
      counter.calls += 1
      return new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
    } }
    return counter
  }
  const writeTree = async (root: string, files: Record<string, string>) => {
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), contents)
    }
  }

  test("the manifest's listed subtrees are the carried set: a listed dot-directory travels, an excluded node_modules and anything unlisted stay, a symlink is skipped by name, and +x is kept", async () => {
    const from = await temporaryRoot()
    await writeTree(from, {
      ".tend-carry": "# the setup\npi/\nclaude-code/.claude/skills/\n!**/node_modules/\nrun: bun install --frozen-lockfile\n",
      "pi/agent/AGENTS.md": "agents",
      "pi/agent/node_modules/dep/index.js": "dep",
      "pi/bin/sync": "#!/bin/sh\n",
      "claude-code/.claude/skills/review/SKILL.md": "skill",
      "claude-code/.claude/projects/session.jsonl": "runtime state",
      "claude-code/.claude/CLAUDE.md": "unlisted",
      "notes.md": "unlisted",
    })
    await chmod(join(from, "pi/bin/sync"), 0o755)
    await symlink(join(from, "notes.md"), join(from, "pi/agent/notes.md"))
    const tree = await collectCarriedTree({ from, manifest: parseCarryManifest(await Bun.file(join(from, ".tend-carry")).text()), previous: null, hash: countingSha256().hash })
    expect(tree.files.map(file => [file.path, file.executable])).toEqual([
      ["claude-code/.claude/skills/review/SKILL.md", false],
      ["pi/agent/AGENTS.md", false],
      ["pi/bin/sync", true],
    ])
    expect(tree.skipped).toEqual(["pi/agent/notes.md"])
    expect(tree.run).toEqual(["bun install --frozen-lockfile"])
    expect(tree.digest).toMatch(/^[0-9a-f]{64}$/)
  })

  test("a tree listing more than 4,096 files is refused with its count", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "many/\n" })
    await mkdir(join(from, "many"))
    for (let index = 0; index < 4_097; index += 1) await writeFile(join(from, "many", `f${index}`), "")
    await expect(fingerprintCarriedTree({ from, previous: null, hash: countingSha256().hash }))
      .rejects.toThrow("4,097 files")
  }, 30_000)

  test("a .tend-carry that is a symlink is refused rather than followed", async () => {
    const from = await temporaryRoot()
    const elsewhere = await temporaryRoot()
    await writeTree(elsewhere, { "manifest": "pi/\n" })
    await symlink(join(elsewhere, "manifest"), join(from, ".tend-carry"))
    await expect(fingerprintCarriedTree({ from, previous: null, hash: countingSha256().hash }))
      .rejects.toThrow(`${from}/.tend-carry is a symlink; the manifest must be a file in the carried tree.`)
  })

  test("an unreadable file in a listed directory is refused as a station source failure", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/locked.md": "secret" })
    await chmod(join(from, "pi", "locked.md"), 0o000)
    try {
      await expect(fingerprintCarriedTree({ from, previous: null, hash: countingSha256().hash }))
        .rejects.toBeInstanceOf(StationSourceFailure)
    } finally {
      await chmod(join(from, "pi", "locked.md"), 0o644)
    }
  })

  test("a staged file a carried replace left behind is never carried", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/one.md": "one", "pi/.tend-carry-incoming-0123456789abcdef-0": "half a replace" })
    expect((await fingerprintCarriedTree({ from, previous: null, hash: countingSha256().hash })).files.map(file => file.path)).toEqual(["pi/one.md"])
  })

  test("a tree without a .tend-carry is refused, naming the manifest", async () => {
    const from = await temporaryRoot()
    await expect(fingerprintCarriedTree({ from, previous: null, hash: countingSha256().hash })).rejects.toThrow(".tend-carry")
  })

  test("the same bytes digest the same whatever order they were written in", async () => {
    const first = await temporaryRoot()
    const second = await temporaryRoot()
    await writeTree(first, { ".tend-carry": "a/\nb/\n", "a/one": "1", "b/two": "2", "a/z/three": "3" })
    await writeTree(second, { "a/z/three": "3", "b/two": "2", "a/one": "1", ".tend-carry": "a/\nb/\n" })
    const hash = countingSha256().hash
    expect((await fingerprintCarriedTree({ from: first, previous: null, hash })).digest)
      .toBe((await fingerprintCarriedTree({ from: second, previous: null, hash })).digest)
  })

  test("an unmoved tree is read by lstat alone across polls, and a change rehashes only the changed file and the digest", async () => {
    const from = await temporaryRoot()
    await writeTree(from, { ".tend-carry": "pi/\n", "pi/one.md": "one", "pi/two.md": "two", "pi/three.md": "three" })
    const sha = countingSha256()
    const first = await fingerprintCarriedTree({ from, previous: null, hash: sha.hash })
    expect(sha.calls).toBe(4)
    sha.calls = 0
    const polled = await fingerprintCarriedTree({ from, previous: first, hash: sha.hash })
    expect(await fingerprintCarriedTree({ from, previous: polled, hash: sha.hash })).toBe(first)
    expect(sha.calls).toBe(0)
    await writeFile(join(from, "pi/two.md"), "two, changed")
    const changed = await fingerprintCarriedTree({ from, previous: first, hash: sha.hash })
    expect(sha.calls).toBe(2)
    expect(changed.digest).not.toBe(first.digest)
    sha.calls = 0
    expect(await fingerprintCarriedTree({ from, previous: changed, hash: sha.hash })).toBe(changed)
    expect(sha.calls).toBe(0)
  })
})
