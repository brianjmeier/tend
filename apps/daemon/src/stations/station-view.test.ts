import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { buildStationViewModule } from "./station-view"
import { DAEMON_SDK_SPECIFIERS } from "../../../../packages/protocol/src/station-view-surface"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const temporaryRoots: string[] = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const viewFixture = () => {
  const root = temporary.createSync("tend-station-view-")
  temporaryRoots.push(root)
  const directory = join(root, "stations", "demo")
  mkdirSync(directory, { recursive: true })
  return {
    directory,
    viewPath: join(directory, "tend.view.tsx"),
  }
}

const buildFailure = async (viewPath: string): Promise<string> => {
  let failure: unknown
  try {
    await buildStationViewModule(viewPath)
  } catch (error) {
    failure = error
  }
  expect(failure).toBeInstanceOf(Error)
  return (failure as Error).message
}

describe("station view world fence", () => {
  test("refuses a transitive node module with its complete local chain", async () => {
    const { directory, viewPath } = viewFixture()
    writeFileSync(viewPath, `import { middle } from "./middle"\nexport default middle`)
    writeFileSync(join(directory, "middle.ts"), `export { middle } from "./deep"`)
    writeFileSync(
      join(directory, "deep.ts"),
      `import { homedir } from "node:os"\nexport const middle = homedir`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toBe(
      [
        "station view build failed: ",
        "tend.view.tsx -> middle.ts -> deep.ts -> node:os -- ",
        "a view renders in the browser, where node:os does not exist; ",
        "do that work in tend.station.ts and put its result in the draw.",
      ].join(""),
    )
    expect(message).not.toContain("\n")
    expect(message.length).toBeLessThanOrEqual(240)
  })

  test("refuses node:fs/promises directly from the view", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(
      viewPath,
      `import { readFile } from "node:fs/promises"\nexport default readFile`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> node:fs/promises")
  })

  test("refuses bare node builtins", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(viewPath, `import { readFile } from "fs"\nexport default readFile`)

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> fs")
    expect(message).toContain("do that work in tend.station.ts")
  })

  test.each([...DAEMON_SDK_SPECIFIERS])(
    "refuses the daemon SDK specifier %s",
    async (specifier) => {
      const { viewPath } = viewFixture()
      writeFileSync(
        viewPath,
        `import daemon from "${specifier}"\nexport default daemon`,
      )

      const message = await buildFailure(viewPath)

      expect(message).toContain(`tend.view.tsx -> ${specifier}`)
      expect(message).toContain("the daemon SDK does not reach the browser")
    },
  )

  test("builds served modules and a pure local helper", async () => {
    const { directory, viewPath } = viewFixture()
    writeFileSync(
      join(directory, "label.ts"),
      `export const label = (value: string) => "hello " + value`,
    )
    writeFileSync(
      viewPath,
      [
        `import { useMemo } from "react"`,
        `import { Chip } from "tend/kit"`,
        `import { label } from "./label"`,
        `export default () => Chip({ children: label(useMemo(() => "view", [])) })`,
      ].join("\n"),
    )

    await expect(buildStationViewModule(viewPath)).resolves.toContain("hello ")
  })

  test("a view naming tend/ui fails at the bundler — the one module is tend/kit (slice 6)", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(viewPath, `import { Chip } from "tend/ui"\nexport default () => Chip({ children: "x" })`)
    await expect(buildStationViewModule(viewPath)).rejects.toThrow(/tend\/ui/)
  })

  test("builds a shared @ui module from the carried copy", async () => {
    const { directory, viewPath } = viewFixture()
    const shared = join(directory, ".tend-ui")
    mkdirSync(shared)
    writeFileSync(
      join(shared, "badge.ts"),
      `export const badge = (label: string) => label.toUpperCase()`,
    )
    writeFileSync(
      viewPath,
      `import { badge } from "@ui/badge"\nexport default () => badge("ready")`,
    )

    await expect(buildStationViewModule(viewPath)).resolves.toContain("toUpperCase")
  })

  test("refuses node modules reached through a shared @ui module", async () => {
    const { directory, viewPath } = viewFixture()
    const shared = join(directory, ".tend-ui")
    mkdirSync(shared)
    writeFileSync(
      join(shared, "unsafe.ts"),
      `import { homedir } from "node:os"\nexport const unsafe = homedir`,
    )
    writeFileSync(
      viewPath,
      `import { unsafe } from "@ui/unsafe"\nexport default unsafe`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> ... -> .tend-ui/unsafe.ts -> node:os")
  })
})

describe("a station's sheet reads only the lib modules its own code reaches", () => {
  const libraryFixture = () => {
    const { directory, viewPath } = viewFixture()
    const lib = join(directory, "..", "..", "lib")
    mkdirSync(lib, { recursive: true })
    symlinkSync(lib, join(directory, "lib"))
    writeFileSync(join(lib, "behind.ts"), `export const behindClass = "mt-32"`)
    writeFileSync(join(lib, "unreached.ts"), `export const unreachedClass = "mt-33"`)
    writeFileSync(
      viewPath,
      `import { reachedClass } from "./lib/reached"\nexport default () => <p className={"mt-30 " + reachedClass()}>x</p>`,
    )
    writeFileSync(join(lib, "reached.ts"), `import { behindClass } from "./behind"\nexport const reachedClass = () => "mt-31 " + behindClass`)
    return { lib, viewPath }
  }

  test("keeps a class returned by a reached .ts module and by one that module imports", async () => {
    const { viewPath } = libraryFixture()
    const source = await buildStationViewModule(viewPath)
    expect(source).toContain(".mt-30")
    expect(source).toContain(".mt-31")
    expect(source).toContain(".mt-32")
  })

  test("keeps a class from a lib module only the station's own code imports, since it can travel in the draw", async () => {
    const { lib, viewPath } = libraryFixture()
    writeFileSync(join(lib, "engine.ts"), `export const engineClass = "mt-36"`)
    writeFileSync(join(viewPath, "..", "tend.station.ts"), `import { engineClass } from "./lib/engine"\nexport default { engineClass }`)
    const source = await buildStationViewModule(viewPath)
    expect(source).toContain(".mt-36")
    expect(source).not.toContain(".mt-33")
  })

  test("drops a class that only a lib module the view does not import uses", async () => {
    const { viewPath } = libraryFixture()
    expect(await buildStationViewModule(viewPath)).not.toContain(".mt-33")
  })

  test("a change to a module the view does not reach leaves the style key alone, and one it reaches moves it", async () => {
    const { lib, viewPath } = libraryFixture()
    const keyOf = async () => /tend\.view\.styles\.([0-9a-f]+)/.exec(await buildStationViewModule(viewPath))![1]
    const before = await keyOf()
    writeFileSync(join(lib, "unreached.ts"), `export const unreachedClass = "mt-34"\n// edited`)
    expect(await keyOf()).toBe(before)
    writeFileSync(join(lib, "reached.ts"), `import { behindClass } from "./behind"\nexport const reachedClass = () => "mt-35 " + behindClass`)
    expect(await keyOf()).not.toBe(before)
  })
})
