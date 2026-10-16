import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"

import { createProgramPreflight, missingTerminalProgram, resolveExecutable, SHIPPED_PROGRAMS, shippedTerminalProgram } from "./program-preflight"
import { createProgramAdapterPathPolicy } from "../agents/source"
import { local, type AgentProgram, type Terminal } from "../../../../packages/tend/src/index"
import { MINIMUM_ZELLIJ_VERSION, tmux, zellij } from "../../../../packages/tend/src/terminals"
import { pi, piTransport } from "../../../../packages/tend/src/agents"
import { launchEnvironmentOf } from "../runtime/launch-environment"

const cleanups: string[] = []
afterEach(async () => {
  for (const directory of cleanups.splice(0)) await rm(directory, { recursive: true, force: true })
})

const CHECKS_AGAIN = "Tend checks again when a changed station reloads or the daemon restarts."

const fakePath = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-preflight-path-"))
  cleanups.push(directory)
  return {
    directory,
    install: async (name: string, script = "exit 0") => {
      await mkdir(join(directory, name, ".."), { recursive: true })
      await writeFile(join(directory, name), `#!/bin/sh\n${script}\n`)
      await chmod(join(directory, name), 0o755)
    },
  }
}

const authoredTerminal = (executable: string): Terminal => ({
  id: "mine",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: [executable, "attach"] }),
})

const readPid = async (file: string): Promise<number | undefined> => {
  try {
    const pid = Number.parseInt((await readFile(file, "utf8")).trim(), 10)
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

const pidFrom = async (file: string): Promise<number | undefined> => {
  const deadline = Date.now() + 3_000
  for (;;) {
    const pid = await readPid(file)
    if (pid !== undefined) return pid
    if (Date.now() > deadline) return undefined
    await Bun.sleep(10)
  }
}

describe("the first-run check on a station's declared programs", () => {
  test("a shipped terminal whose program is not on PATH is named with how to install it", async () => {
    const path = await fakePath()
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    expect(await preflight.check(local({ terminal: zellij() }))).toBe(
      `zellij is not on PATH: install zellij ${MINIMUM_ZELLIJ_VERSION} or newer (https://zellij.dev/documentation/installation). ${CHECKS_AGAIN}`,
    )
    expect(await preflight.check(local({ terminal: tmux() }))).toBe(
      `tmux is not on PATH: install tmux from your package manager (apt install tmux, brew install tmux). ${CHECKS_AGAIN}`,
    )
  })

  test("a present zellij is asked its version on that same PATH, and an old one is named as itself", async () => {
    const path = await fakePath()
    await path.install("zellij", 'echo "zellij 0.44.0"')
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    expect(await preflight.check(local({ terminal: zellij() }))).toBe(
      `zellij 0.44.0 is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string). ${CHECKS_AGAIN}`,
    )
    await path.install("zellij", 'echo "zellij 0.44.1"')
    expect(await preflight.check(local({ terminal: zellij() }))).toBeNull()
  })

  test("a zellij named by path is asked its version as that file, not as whatever PATH holds", async () => {
    const path = await fakePath()
    await path.install(join("opt", "zellij"), 'echo "zellij 0.44.0"')
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    expect(await preflight.check(local({ terminal: authoredTerminal(join(path.directory, "opt", "zellij")) }))).toBe(
      `zellij 0.44.0 is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string). ${CHECKS_AGAIN}`,
    )
    await path.install("zellij", `echo "zellij ${MINIMUM_ZELLIJ_VERSION}"`)
    expect(await preflight.check(local({ terminal: authoredTerminal(join(path.directory, "opt", "zellij")) }))).toBe(
      `zellij 0.44.0 is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string). ${CHECKS_AGAIN}`,
    )
  })

  test("an authored adapter's program is checked for presence only, by the program its attach names", async () => {
    const path = await fakePath()
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    expect(await preflight.check(local({ terminal: authoredTerminal("mymux") }))).toBe(
      `The terminal "mine" runs "mymux", which is not on PATH. ${CHECKS_AGAIN}`,
    )
    await path.install("mymux")
    expect(await preflight.check(local({ terminal: authoredTerminal("mymux") }))).toBeNull()
  })

  test("a present terminal with a missing configured agent program is not a global problem", async () => {
    const path = await fakePath()
    await path.install("mymux")
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    const guided = pi({ guidance: { source: "---\nname: my-pairing\ndescription: Mine.\n---\nAsk first.\n" } })
    expect(await preflight.check(local({ terminal: authoredTerminal("mymux"), agent: pi() }))).toBeNull()
    expect(await preflight.check(local({ terminal: authoredTerminal("mymux"), agent: guided }))).toBeNull()
  })

  test("no agent program is in the first-run table: a provider is optional, never a frame (A8)", () => {
    expect(Object.keys(SHIPPED_PROGRAMS).sort()).toEqual(["tmux", "zellij"])
  })

  test("a spawn asks presence alone of a shipped terminal, and nothing of one Tend does not ship (C2)", async () => {
    const path = await fakePath()
    const needed = shippedTerminalProgram(zellij())
    expect(needed?.executable).toBe("zellij")
    expect(await missingTerminalProgram(needed!, path.directory)).toBe(`zellij is not on PATH: install zellij ${MINIMUM_ZELLIJ_VERSION} or newer (https://zellij.dev/documentation/installation).`)
    await path.install("zellij", "echo zellij 0.1.0")
    expect(await missingTerminalProgram(needed!, path.directory)).toBeUndefined()
    expect(shippedTerminalProgram(authoredTerminal("mymux"))).toBeUndefined()
    expect(shippedTerminalProgram(authoredTerminal("/opt/bin/zellij"))).toBeUndefined()
  })

  test("the agent program's command is never invoked at activation preflight", async () => {
    const path = await fakePath()
    await path.install("mymux")
    let asked = 0
    const agent: AgentProgram = {
      id: "custom",
      effort: { kind: "none" },
      transport: piTransport(),
      command: () => {
        asked += 1
        throw new Error("the preflight must not ask an agent program")
      },
    }
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    expect(await preflight.check(local({ terminal: authoredTerminal("mymux"), agent }))).toBeNull()
    expect(asked).toBe(0)
  })

  test("a program named by path is taken as itself and reported as the adapter's choice, and a file that is not executable does not count", async () => {
    const path = await fakePath()
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    const elsewhere = join(path.directory, "opt", "mymux")
    expect(await preflight.check(local({ terminal: authoredTerminal(elsewhere) }))).toBe(
      `The terminal "mine" runs "${elsewhere}", which is not an executable file. ${CHECKS_AGAIN}`,
    )
    await path.install(join("opt", "mymux"))
    expect(await preflight.check(local({ terminal: authoredTerminal(elsewhere) }))).toBeNull()
    await writeFile(join(path.directory, "mymux"), "#!/bin/sh\nexit 0\n", { mode: 0o644 })
    expect(await resolveExecutable("mymux", path.directory)).toBeUndefined()
    await path.install("mymux")
    expect(await resolveExecutable("mymux", `:${path.directory}`)).toBe(join(path.directory, "mymux"))
    expect(await resolveExecutable("mymux", undefined)).toBeUndefined()
  })

  test("a relative PATH entry is not searched: a launch would not find it either", async () => {
    const path = await fakePath()
    await path.install("mymux")
    const fromHere = relative(process.cwd(), path.directory)
    expect(fromHere.startsWith("/")).toBe(false)
    expect(await resolveExecutable("mymux", fromHere)).toBeUndefined()
    expect(await resolveExecutable("mymux", `${fromHere}:${path.directory}`)).toBe(join(path.directory, "mymux"))
  })

  test("a PATH the launch policy refuses is the one sentence, before any program is looked for", async () => {
    const path = await fakePath()
    await path.install("mymux")
    await path.install("pi")
    const bin = await mkdtemp(join(tmpdir(), "tend-preflight-bin-"))
    cleanups.push(bin)
    const launchPath = createProgramAdapterPathPolicy(bin)
    const declared = local({ terminal: authoredTerminal("mymux"), agent: pi() })
    expect(await createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: `./bin:${path.directory}` })), timers: testClock({ startsAt: 0 }), launchPath }).check(declared)).toBe(
      `Tend's Pi program adapter cannot prepare a safe PATH. Every entry of the PATH the daemon inherited must be an absolute directory. ${CHECKS_AGAIN}`,
    )
    expect(await createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: `${path.directory}:` })), timers: testClock({ startsAt: 0 }), launchPath }).check(declared)).toBe(
      `Tend's Pi program adapter cannot prepare a safe PATH. Every entry of the PATH the daemon inherited must be an absolute directory. ${CHECKS_AGAIN}`,
    )
    expect(await createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 }), launchPath }).check(declared)).toBeNull()
  })

  test("an adapter that refuses the ask is left to speak at spawn", async () => {
    const path = await fakePath()
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    const refusing: Terminal = {
      ...authoredTerminal("mymux"),
      attach: () => {
        throw new Error("no such session")
      },
    }
    expect(await preflight.check(local({ terminal: refusing }))).toBeNull()
  })

  test("an aborted check signal stops the version probe it started", async () => {
    const path = await fakePath()
    const pidFile = join(path.directory, "zellij.pid")
    const controller = new AbortController()
    await path.install("zellij", `echo $$ > ${JSON.stringify(pidFile)}\nexec /bin/sleep 30`)
    const preflight = createProgramPreflight({ launchEnvironment: launchEnvironmentOf(() => ({ PATH: path.directory })), timers: testClock({ startsAt: 0 })})
    const checking = preflight.check(local({ terminal: zellij() }), controller.signal)
    const pid = await pidFrom(pidFile)
    expect(pid).toBeNumber()
    controller.abort()
    expect(await checking).toBeNull()
    expect(() => process.kill(pid!, 0)).toThrow()
  })
})
