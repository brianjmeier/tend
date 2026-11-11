import { testClock } from "../../../../packages/protocol/src/test-clock"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(async () => {
  try {
    await runtime.dispose()
  } finally {
    await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  }
})
import { describe, expect, test } from "bun:test"
import { mkdir, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { SettingsRefusal } from "../../../../packages/tend/src/settings"

import {
  buildStationBundle,
  loadStationBundle,
  stationOwningFailure,
  stationStackOf,
} from "./station-build"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const temporaryRoots: string[] = []
const temporaryDirectory = async () => {
  const root = await temporary.create("tend-build-")
  temporaryRoots.push(root)
  return root
}

const writeStation = async (source: string) => {
  const root = await temporaryDirectory()
  const directory = join(root, "sample")
  await mkdir(directory, { recursive: true })
  const entryPath = join(directory, "tend.station.ts")
  await writeFile(entryPath, source)
  return {
    entryPath,
    directoryName: "sample",
    stateDirectory: join(root, "state"),
  }
}

const VALID_STATION = `
import { defineStation, local, type Terminal } from "tend"

const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "sample",
  title: "Sample",
  machine: local({ terminal }),
})
`

describe("buildStationBundle", () => {
  test("a station importing tend builds, evaluates, and answers its config", async () => {
    const options = await writeStation(VALID_STATION)
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.id).toBe("sample")
    expect(config.title).toBe("Sample")
    expect(config.machine.transport).toBe("local")
  })

  test("the bundle shares the daemon's own SDK — a defineStation refusal is the daemon's", async () => {
    const options = await writeStation(`
      import { defineStation, local } from "tend"
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "bad id with spaces", title: "X" } as never)
    `)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(/top level failed.*machine|top level failed.*id/)
  })

  test("an import that resolves nowhere fails the build, naming the specifier", async () => {
    const options = await writeStation(`
      import { mystery } from "no-such-package-anywhere"
      export default mystery
    `)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(
      /could not be built.*no-such-package-anywhere/,
    )
  })

  test("a throwing top level wears its own heading", async () => {
    const options = await writeStation(`
      throw new Error("the top level could not decide")
      export default {}
    `)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(
      /top level failed.*the top level could not decide/,
    )
  })

  test("a station top level that does not finish times out after 30 seconds", async () => {
    const options = await writeStation(`
      await new Promise(() => {})
      export default {}
    `)
    let scheduledFor: number | undefined
    const loading = buildStationBundle({ runtime,
      ...options,
      timers: {
        setTimeout: (callback, delayMs) => {
          scheduledFor = delayMs
          queueMicrotask(callback)
          return callback
        },
        clearTimeout: () => {},
      },
    })

    expect(await loading.catch((error) => error.message)).toBe(
      "The station did not finish loading within 30 seconds.",
    )
    expect(scheduledFor).toBe(30_000)
  })

  test("a timed-out top level cannot become an activation when it resolves late", async () => {
    const gateKey = `tend-late-station-${crypto.randomUUID()}`
    let finishTopLevel!: () => void
    const gate = new Promise<void>((resolve) => {
      finishTopLevel = resolve
    })
    Reflect.set(globalThis, Symbol.for(gateKey), gate)
    const options = await writeStation(`
      import { defineStation, local, type Terminal } from "tend"
      await globalThis[Symbol.for(${JSON.stringify(gateKey)})]
      const terminal: Terminal = {
        id: "fake", spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }), alive: async () => true,
        kill: async () => {}, attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "late", title: "Late", machine: local({ terminal }),
      })
    `)
    let fireTimeout: (() => void) | undefined
    const cleared: unknown[] = []
    const loading = buildStationBundle({ runtime,
      ...options,
      timers: {
        setTimeout: (callback) => {
          fireTimeout = callback
          return callback
        },
        clearTimeout: (handle) => cleared.push(handle),
      },
    })
    while (fireTimeout === undefined) await Bun.sleep(0)
    fireTimeout()

    await expect(loading).rejects.toThrow(
      "The station did not finish loading within 30 seconds.",
    )
    expect(cleared).toHaveLength(1)
    expect(await readdir(join(options.stateDirectory, "station-builds"))).toEqual([])

    finishTopLevel()
    await Bun.sleep(0)
    await expect(loading).rejects.toThrow(
      "The station did not finish loading within 30 seconds.",
    )
    Reflect.deleteProperty(globalThis, Symbol.for(gateKey))
  })

  test("a file without a default export is refused speakably", async () => {
    const options = await writeStation(`export const x = 1`)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(
      /default-export a defineStation/,
    )
  })

  test("a default export that is not a defineStation value is refused", async () => {
    const options = await writeStation(`export default { id: "x" }`)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(
      /exported value is invalid/,
    )
  })

  test("the top level runs once per load — two loads run it twice", async () => {
    const key = `tend-test-${crypto.randomUUID()}`
    const options = await writeStation(`
      import { defineStation, local, type Terminal } from "tend"
      const bag = globalThis as Record<string, unknown>
      bag[${JSON.stringify(key)}] = ((bag[${JSON.stringify(key)}] as number) ?? 0) + 1
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "sample", title: "S", machine: local({ terminal }) })
    `)
    await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })
    await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })
    expect((globalThis as Record<string, unknown>)[key]).toBe(2)
  })

  test("tend/terminals resolves to the daemon's own adapters", async () => {
    const options = await writeStation(`
      import { defineStation, local } from "tend"
      import { zellij } from "tend/terminals"
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "sample",
        title: "Sample",
        machine: local({ terminal: zellij() }),
      })
    `)
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.machine.terminal.id).toBe("zellij")
  })

  test("a station's code imports the board-authoring actions from tend/kit; the daemon serves the kit's own", async () => {
    const options = await writeStation(`
      import { defineStation, local, type Terminal } from "tend"
      import { boardActions, relativePlacement } from "tend/kit"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      const placed = relativePlacement(
        { revision: 1, shapes: [{ id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 40 }] },
        { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 40 } },
      )
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "sample",
        title: String(placed.x),
        machine: local({ terminal }),
        actions: { ...boardActions },
      })
    `)
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.title).toBe("120")
    expect(Object.keys(config.actions ?? {})).toEqual([
      "boardConvertLegacy",
      "boardPlace",
      "boardFlowchart",
      "boardMermaid",
      "boardTable",
      "boardMermaidSource",
      "boardMermaidRevise",
      "boardFlowchartSource",
      "boardFlowchartRevise",
    ])
    const { boardActions } = await import("../../../../packages/kit/src/board-authoring")
    expect(config.actions?.boardPlace?.run).toBe(boardActions.boardPlace.run)
  })

  test("a station's presenter code reads the notice bounds from tend/kit in its controller too", async () => {
    const options = await writeStation(`
      import { defineStation, local, type Terminal } from "tend"
      import { NOTICE_HEADLINE_MAX, NOTICES_MAX } from "tend/kit"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "sample",
        title: \`\${NOTICES_MAX}/\${NOTICE_HEADLINE_MAX}\`,
        machine: local({ terminal }),
      })
    `)
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.title).toBe("50/120")
  })

  test("a station's code importing a view piece from tend/kit fails the build, naming it", async () => {
    const options = await writeStation(`
      import { Chip } from "tend/kit"
      export default Chip
    `)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(/could not be built.*Chip/)
  })

  const SETTINGS_STATION = `
      import { defineStation, local, type Terminal } from "tend"
      import values from "tend/settings"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "sample", title: JSON.stringify(values), machine: local({ terminal }) })
  `

  test("tend/settings carries the settings.json standing beside the entry", async () => {
    const options = await writeStation(SETTINGS_STATION)
    await writeFile(
      join(dirname(options.entryPath), "settings.json"),
      JSON.stringify({ login: "brian", repositories: ["me/app"] }),
    )
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.title).toBe('{"login":"brian","repositories":["me/app"]}')
  })

  test("tend/settings is empty when no settings.json stands beside the entry", async () => {
    const options = await writeStation(SETTINGS_STATION)
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).config
    expect(config.title).toBe("{}")
  })

  test("a settings.json that does not parse still builds, and settingsOf refuses it in the settings sentence with the settings it judged", async () => {
    const options = await writeStation(SETTINGS_STATION.replace(
      'import { defineStation, local, type Terminal } from "tend"',
      'import { defineStation, local, setting, settingsOf, type Terminal } from "tend"',
    ).replace("export default", 'settingsOf({ login: setting.text({ title: "Login" }) }, values, "sample")\n      export default'))
    await writeFile(join(dirname(options.entryPath), "settings.json"), "{ nope")
    const refusal = await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime }).then(() => null, (error: unknown) => error)
    expect(refusal).toBeInstanceOf(SettingsRefusal)
    expect((refusal as SettingsRefusal).message).toStartWith('The settings file of "sample" is not valid JSON:')
    expect((refusal as SettingsRefusal).settings).toEqual({ login: { kind: "text", title: "Login" } })
  })

  test("an unknown tend submodule fails the build, naming itself", async () => {
    const options = await writeStation(`
      import { anything } from "tend/mystery"
      export default anything
    `)
    await expect(buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })).rejects.toThrow(/tend\/mystery/)
  })

  test("relative imports bundle in", async () => {
    const root = await temporaryDirectory()
    const directory = join(root, "sample")
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "title.ts"), `export const title = "From Beside"`)
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      import { title } from "./title"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [], id: "sample", title, machine: local({ terminal }) })
      `,
    )
    const bundled = await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, runtime,
      entryPath: join(directory, "tend.station.ts"),
      directoryName: "sample",
      stateDirectory: join(root, "state"),
    })
    expect(bundled.config.title).toBe("From Beside")
  })

  test("stations built one after another into the same state directory all evaluate", async () => {
    const root = await temporaryDirectory()
    const stateDirectory = join(root, "state")
    const titles: string[] = []
    for (const name of ["first", "second", "third"]) {
      const directory = join(root, name)
      await mkdir(directory, { recursive: true })
      const entryPath = join(directory, "tend.station.ts")
      await writeFile(entryPath, VALID_STATION.replace('title: "Sample"', `title: ${JSON.stringify(name)}`))
      titles.push((await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, runtime, entryPath, directoryName: name, stateDirectory })).config.title)
    }
    expect(titles).toEqual(["first", "second", "third"])
    expect(await readdir(join(stateDirectory, "station-builds"))).toEqual([])
  })

  test("built bundles do not accumulate in the state directory", async () => {
    const options = await writeStation(VALID_STATION)
    await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })
    await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })
    const remaining = await readdir(join(options.stateDirectory, "station-builds"))
    expect(remaining).toEqual([])
  })

  test("an accepted bundle can be retained and evaluated again without rebuilding", async () => {
    const options = await writeStation(VALID_STATION)
    const bundle = await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...options, runtime })
    const retainedPath = join(options.stateDirectory, "retained.mjs")
    await writeFile(retainedPath, bundle.source)

    expect((await loadStationBundle({ timers: testClock({ startsAt: 0 }).timers, bundlePath: retainedPath })).title).toBe(
      "Sample",
    )
  })
})

const FAILING_STATION = VALID_STATION.replace(
  'machine: local({ terminal }),',
  `machine: local({ terminal }),
  actions: {
    fail: { description: "Fail in the station's own code", input: {}, run: () => { throw new Error("the station failed") } },
    call: { description: "Call what it is handed", input: {}, run: (_tend: unknown, input: { readonly boom: () => void }) => { input.boom(); return null } },
  },`,
)

describe("which station a failure belongs to", () => {
  const failureOf = (run: () => unknown): unknown => {
    try {
      run()
    } catch (error) {
      return error
    }
    throw new Error("expected a failure")
  }
  const built = async () => (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...(await writeStation(FAILING_STATION)), runtime })).config
  const runOf = (config: Awaited<ReturnType<typeof built>>, name: string) => config.actions![name]!.run as (tend: unknown, input: unknown) => unknown

  test("a failure whose top frame is a running station's own code is that station's", async () => {
    const config = await built()
    const failure = failureOf(() => runOf(config, "fail")(undefined, {}))
    expect(stationOwningFailure(failure, [config])).toBe("sample")
  })

  test("a failure thrown by daemon code a station called stays the daemon's", async () => {
    const config = await built()
    const failure = failureOf(() => runOf(config, "call")(undefined, { boom: () => { throw new Error("a daemon defect") } }))
    expect(stationOwningFailure(failure, [config])).toBeNull()
  })

  test("a failure is no station's when the code it ran in is no longer running", async () => {
    const config = await built()
    const failure = failureOf(() => runOf(config, "fail")(undefined, {}))
    expect(stationOwningFailure(failure, [])).toBeNull()
  })

  test("a rejection that carries no stack is no station's", async () => {
    expect(stationOwningFailure("a bare string", [await built()])).toBeNull()
  })

  test("a stack names the station's own files under its directory, and a file outside it by where it really is", async () => {
    const station = await writeStation(FAILING_STATION.replace(
      'run: () => { throw new Error("the station failed") }',
      'run: () => { outside(); return null }',
    ).replace('import { defineStation', 'import { outside } from "../shared/outside"\nimport { defineStation'))
    const shared = join(dirname(dirname(station.entryPath)), "shared")
    await mkdir(shared, { recursive: true })
    await writeFile(join(shared, "outside.ts"), 'export const outside = (): never => {\n  throw new Error("shared code failed")\n}\n')
    const config = (await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, ...station, runtime })).config
    const failure = failureOf(() => runOf(config, "fail")(undefined, {}))
    expect(stationOwningFailure(failure, [config])).toBe("sample")
    const stack = stationStackOf(failure, config, "sample")
    expect(stack[0]).toContain(`(${await realpath(shared)}/outside.ts:2:`)
    expect(stack.some((frame) => frame.includes("sample/tend.station.ts:"))).toBe(true)
    expect(stack.some((frame) => frame.includes("sample/shared/") || frame.includes("sample/outside.ts"))).toBe(false)
  })
})
