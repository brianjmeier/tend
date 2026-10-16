import { describe, expect, test } from "bun:test"
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  makeCommandRunner,
  tmux,
  zellij,
  type CommandResult,
  type CommandRunner,
} from "./terminals"

const fakeRunner = (
  answer: (argv: readonly string[]) => Partial<CommandResult> | undefined = () =>
    undefined,
) => {
  const calls: string[][] = []
  return {
    calls,
    runner: {
      run: async (argv: readonly string[]) => {
        calls.push([...argv])
        const scripted = answer(argv)
        return {
          exitCode: scripted?.exitCode ?? 0,
          stdout: scripted?.stdout ?? "",
          stderr: scripted?.stderr ?? "",
        }
      },
    },
  }
}

const LAUNCH_VARIABLES = { PATH: "/launch/bin:/usr/bin:/bin" }

const adapterCases = [
  {
    name: "zellij",
    make: (runner: CommandRunner) => zellij({ runnerIn: () => runner }),
    isCreate: (argv: readonly string[]) => argv.includes("--create-background"),
    isCleanup: (argv: readonly string[]) =>
      argv.includes("kill-session") || argv.includes("delete-session"),
    absent: (argv: readonly string[]): Partial<CommandResult> | undefined =>
      argv.includes("list-sessions") ? { stdout: "" } : undefined,
    stillAlive: (
      argv: readonly string[],
      id: string,
    ): Partial<CommandResult> | undefined =>
      argv.includes("list-sessions")
        ? { stdout: `${id} [Created 2s ago]` }
        : undefined,
  },
  {
    name: "tmux",
    make: (runner: CommandRunner) => tmux({ runnerIn: () => runner }),
    isCreate: (argv: readonly string[]) => argv.includes("new-session"),
    isCleanup: (argv: readonly string[]) => argv.includes("kill-session"),
    absent: (argv: readonly string[]): Partial<CommandResult> | undefined =>
      argv.includes("has-session") ? { exitCode: 1 } : undefined,
    stillAlive: (
      argv: readonly string[],
      _id: string,
    ): Partial<CommandResult> | undefined =>
      argv.includes("has-session") ? { exitCode: 0 } : undefined,
  },
]

describe("the launch environment", () => {
  test("each adapter runs its own commands in the environment the daemon hands it", async () => {
    const seen: Readonly<Record<string, string>>[] = []
    const runnerIn = (environment: Readonly<Record<string, string>>): CommandRunner => {
      seen.push(environment)
      return fakeRunner((argv) => argv.includes("has-session") ? { exitCode: 1 } : undefined).runner
    }

    await zellij({ runnerIn }).alive("tend-aaa", LAUNCH_VARIABLES)
    await tmux({ runnerIn }).alive("tend-aaa", LAUNCH_VARIABLES)

    expect(seen).toEqual([
      { ...LAUNCH_VARIABLES, ZELLIJ_SOCKET_DIR: expect.stringMatching(/^\/tmp\/tend-zellij-\d+$/) },
      LAUNCH_VARIABLES,
    ])
  })

  test("the Bun runner runs a command in exactly the environment it was given", async () => {
    const result = await makeCommandRunner({ PATH: "/usr/bin:/bin", TEND_ONLY: "this" }).run(["env"])

    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim().split("\n").sort()).toEqual(["PATH=/usr/bin:/bin", "TEND_ONLY=this"])
  })
})

describe.each(adapterCases)("$name retirable spawn contract", (adapterCase) => {
  test("retire before start prevents the create command", async () => {
    const { calls, runner } = fakeRunner(adapterCase.absent)
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    await operation.retire()

    await expect(operation.result).rejects.toThrow(
      "The terminal adapter did not answer within 5 seconds.",
    )
    expect(calls).toEqual([])
  })

  test("retire during start waits for creation, removes it, and is idempotent", async () => {
    const calls: string[][] = []
    let finishCreate!: (result: CommandResult) => void
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (adapterCase.isCreate(argv)) {
          return new Promise<CommandResult>((resolve) => {
            finishCreate = resolve
          })
        }
        const scripted = adapterCase.absent(argv)
        return {
          exitCode: scripted?.exitCode ?? 0,
          stdout: scripted?.stdout ?? "",
          stderr: scripted?.stderr ?? "",
        }
      },
    }
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)
    while (!calls.some(adapterCase.isCreate)) await Bun.sleep(0)

    const firstRetirement = operation.retire()
    const secondRetirement = operation.retire()
    expect(secondRetirement).toBe(firstRetirement)
    finishCreate({ exitCode: 0, stdout: "", stderr: "" })

    await firstRetirement
    await expect(operation.result).rejects.toBeDefined()
    expect(calls.some(adapterCase.isCleanup)).toBe(true)
  })

  test("retire after result settlement removes the revealed process", async () => {
    const { calls, runner } = fakeRunner(adapterCase.absent)
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    const id = await operation.result
    await operation.retire()

    expect(id.startsWith("tend-")).toBe(true)
    expect(calls.some(adapterCase.isCleanup)).toBe(true)
  })

  test("a rejected create still has an idempotent cleanup retirement", async () => {
    const { calls, runner } = fakeRunner((argv) => {
      if (adapterCase.isCreate(argv)) {
        return { exitCode: 1, stderr: "create rejected" }
      }
      return adapterCase.absent(argv)
    })
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    await expect(operation.result).rejects.toThrow(/create rejected/)
    const firstRetirement = operation.retire()
    expect(operation.retire()).toBe(firstRetirement)
    await firstRetirement
    expect(calls.some(adapterCase.isCleanup)).toBe(true)
  })

  test("retirement rejects while its process still answers alive", async () => {
    let revealedId = ""
    const { runner } = fakeRunner((argv) => {
      if (adapterCase.isCreate(argv)) return undefined
      return adapterCase.stillAlive(argv, revealedId)
    })
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)
    revealedId = await operation.result

    await expect(operation.retire()).rejects.toThrow()
  })

  test("a rejected cleanup may retire only after explicit absence is proven", async () => {
    const { runner } = fakeRunner((argv) => {
      if (adapterCase.isCreate(argv)) return undefined
      if (adapterCase.isCleanup(argv)) {
        return { exitCode: 2, stderr: "permission denied" }
      }
      return adapterCase.absent(argv)
    })
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    await operation.result
    await expect(operation.retire()).resolves.toBeUndefined()
  })

  test("a rejected cleanup plus failed verification rejects", async () => {
    const { runner } = fakeRunner((argv) => {
      if (adapterCase.isCreate(argv)) return undefined
      return { exitCode: 2, stderr: "permission denied" }
    })
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    await operation.result
    await expect(operation.retire()).rejects.toThrow(/permission denied/)
  })

  test("a thrown verification command rejects retirement", async () => {
    const operation = adapterCase.make({
      run: async (argv) => {
        if (adapterCase.isCreate(argv)) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (adapterCase.isCleanup(argv)) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        throw new Error("verification transport failed")
      },
    }).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)

    await operation.result
    await expect(operation.retire()).rejects.toThrow(
      /verification transport failed/,
    )
  })
})

describe.each([
  {
    name: "zellij",
    make: (runner: CommandRunner, environmentDirectory: string) =>
      zellij({ runnerIn: () => runner, environmentDirectory }),
    absent: (argv: readonly string[]): Partial<CommandResult> | undefined =>
      argv.includes("list-sessions") ? { stdout: "" } : undefined,
  },
  {
    name: "tmux",
    make: (runner: CommandRunner, environmentDirectory: string) =>
      tmux({ runnerIn: () => runner, environmentDirectory }),
    absent: (argv: readonly string[]): Partial<CommandResult> | undefined =>
      argv.includes("has-session") ? { exitCode: 1 } : undefined,
  },
])("$name private wrapper path custody", (adapterCase) => {
  test("a path-like session id cannot remove a file outside the private directory", async () => {
    const parent = await mkdtemp(join(tmpdir(), "tend-wrapper-path-test-"))
    const environmentDirectory = join(parent, "environment")
    const victim = join(parent, "victim.sh")
    await mkdir(environmentDirectory, { mode: 0o700 })
    await writeFile(victim, "untouched", { mode: 0o700 })
    const { runner } = fakeRunner(adapterCase.absent)

    try {
      await expect(
        adapterCase.make(runner, environmentDirectory).kill("../victim", LAUNCH_VARIABLES),
      ).resolves.toBeUndefined()
      expect(await readFile(victim, "utf8")).toBe("untouched")
    } finally {
      await rm(parent, { recursive: true, force: true })
    }
  })
})

describe("zellij", () => {
  test("declares its id — the string move compares", () => {
    expect(zellij().id).toBe("zellij")
  })

  test("spawn creates a detached background session from a KDL layout", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-zellij-env-test-"),
    )
    const { calls, runner } = fakeRunner()
    const terminal = zellij({ runnerIn: () => runner, environmentDirectory })
    const secret = "credential-'line\ntwo"
    const id = await terminal.spawn({
      executable: "/bin/zsh",
      args: ["-lc", "echo hi"],
      cwd: "/tmp/work",
      env: { GH_PAGER: "cat", TEND_SESSION_TOKEN: secret },
    }, LAUNCH_VARIABLES).result
    expect(id.startsWith("tend-")).toBe(true)
    const [argv] = calls
    expect(argv[0]).toBe("zellij")
    expect(argv).toContain("--layout-string")
    expect(argv).toContain("attach")
    expect(argv).toContain("--create-background")
    expect(argv[argv.length - 1]).toBe(id)
    const layout = argv[argv.indexOf("--layout-string") + 1]
    expect(layout).not.toContain("/usr/bin/env")
    expect(layout).not.toContain("GH_PAGER")
    expect(layout).not.toContain(secret)
    expect(layout).toContain('"/bin/zsh"')
    expect(layout).toContain('cwd="/tmp/work"')
    expect(layout).toContain("show_startup_tips false")
    const wrapperPath = `${environmentDirectory}/${id}.sh`
    const wrapperStat = await lstat(wrapperPath)
    expect(wrapperStat.isFile()).toBe(true)
    expect(wrapperStat.isSymbolicLink()).toBe(false)
    expect(wrapperStat.mode & 0o7777).toBe(0o700)
    expect(wrapperStat.nlink).toBe(1)
    expect(await readFile(wrapperPath, "utf8")).toContain(
      `TEND_SESSION_TOKEN=credential-'"'"'line\ntwo`,
    )

    await terminal.kill(id, LAUNCH_VARIABLES)
    expect(await Bun.file(wrapperPath).exists()).toBe(false)
    await rmdir(environmentDirectory)
  })

  test("a plain launch runs its executable directly", async () => {
    const { calls, runner } = fakeRunner()
    await zellij({ runnerIn: () => runner }).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES).result
    const layout = calls[0][calls[0].indexOf("--layout-string") + 1]
    expect(layout).toContain('command="/bin/sh"')
    expect(layout).not.toContain("/usr/bin/env")
  })

  test("a substituted private wrapper directory is refused without touching its target", async () => {
    const parent = await mkdtemp(join(tmpdir(), "tend-zellij-hostile-"))
    const target = join(parent, "outside")
    const environmentDirectory = join(parent, "environment")
    await mkdir(target, { mode: 0o700 })
    const victim = join(target, "victim")
    await writeFile(victim, "untouched", { mode: 0o600 })
    await symlink(target, environmentDirectory)
    const { calls, runner } = fakeRunner()

    await expect(
      zellij({ runnerIn: () => runner, environmentDirectory }).spawn({
        executable: "/bin/sh",
        env: { TEND_SESSION_TOKEN: "credential" },
      }, LAUNCH_VARIABLES).result,
    ).rejects.toThrow(/owner-held directory/)

    expect(calls).toEqual([])
    expect(await readFile(victim, "utf8")).toBe("untouched")
    await unlink(environmentDirectory)
    await unlink(victim)
    await rmdir(target)
    await rmdir(parent)
  })

  test("a failed private-wrapper write leaves no credential file behind", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-zellij-write-failure-"),
    )
    const fs = process.getBuiltinModule("node:fs")
    const originalFsync = fs.fsyncSync
    fs.fsyncSync = () => {
      throw new Error("injected fsync failure")
    }
    try {
      await expect(
        zellij({ runnerIn: () => fakeRunner().runner, environmentDirectory }).spawn({
          executable: "/bin/sh",
          env: { TEND_SESSION_TOKEN: "credential" },
        }, LAUNCH_VARIABLES).result,
      ).rejects.toThrow(/injected fsync failure/)
    } finally {
      fs.fsyncSync = originalFsync
    }

    expect(await readdir(environmentDirectory)).toEqual([])
    await rm(environmentDirectory, { recursive: true, force: true })
  })

  test("a thrown spawn removes its credential wrapper and preserves the rejection", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-zellij-thrown-spawn-"),
    )
    const spawnFailure = new Error("spawn transport failed")
    const secret = "credential"
    let wrapperContainedSecret = false
    const operation = zellij({
      runnerIn: (): CommandRunner => ({
        run: async () => {
          const [wrapperName] = await readdir(environmentDirectory)
          wrapperContainedSecret = (
            await readFile(join(environmentDirectory, wrapperName!), "utf8")
          ).includes(secret)
          throw spawnFailure
        },
      }),
      environmentDirectory,
    }).spawn({
      executable: "/bin/sh",
      env: { TEND_SESSION_TOKEN: secret },
    }, LAUNCH_VARIABLES)

    await expect(operation.result).rejects.toBe(spawnFailure)
    expect(wrapperContainedSecret).toBe(true)
    expect(await readdir(environmentDirectory)).toEqual([])
    await rmdir(environmentDirectory)
  })

  test("a rejected spawn removes its credential wrapper before terminal cleanup settles", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-zellij-rejected-spawn-"),
    )
    let cleanupStarted!: () => void
    const enteredCleanup = new Promise<void>((resolve) => {
      cleanupStarted = resolve
    })
    let releaseCleanup!: () => void
    const cleanupReleased = new Promise<void>((resolve) => {
      releaseCleanup = resolve
    })
    const operation = zellij({
      runnerIn: (): CommandRunner => ({
        run: async (argv) => {
          if (argv.includes("--create-background")) {
            return { exitCode: 1, stdout: "", stderr: "create rejected" }
          }
          if (argv.includes("kill-session")) {
            cleanupStarted()
            await cleanupReleased
            return { exitCode: 0, stdout: "", stderr: "" }
          }
          if (argv.includes("--version")) {
            return { exitCode: 0, stdout: "zellij 0.44.3", stderr: "" }
          }
          return { exitCode: 0, stdout: "", stderr: "" }
        },
      }),
      environmentDirectory,
    }).spawn({
      executable: "/bin/sh",
      env: { TEND_SESSION_TOKEN: "credential" },
    }, LAUNCH_VARIABLES)
    const result = operation.result.catch((error: unknown) => error)

    await enteredCleanup
    expect(await readdir(environmentDirectory)).toEqual([])
    releaseCleanup()
    await expect(result).resolves.toBeInstanceOf(Error)
    await rmdir(environmentDirectory)
  })

  test("a failed spawn on an old zellij names the version, not a Tend defect", async () => {
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("--layout-string")) {
        return { exitCode: 2, stderr: "error: Found argument '--layout-string'" }
      }
      if (argv.includes("--version")) return { stdout: "zellij 0.43.1" }
      return undefined
    })
    await expect(
      zellij({ runnerIn: () => runner }).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES).result,
    ).rejects.toThrow(/0\.43\.1.*0\.44\.1|0\.44\.1.*0\.43\.1/)
  })

  test("a failed spawn on a good zellij speaks the failure", async () => {
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("--layout-string")) {
        return { exitCode: 1, stderr: "something else broke" }
      }
      if (argv.includes("--version")) return { stdout: "zellij 0.44.3" }
      return undefined
    })
    await expect(
      zellij({ runnerIn: () => runner }).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES).result,
    ).rejects.toThrow(/something else broke/)
  })

  test("alive reads the listing: running yes, corpse no, absent no", async () => {
    const listing = [
      "tend-aaa [Created 2s ago]",
      "tend-bbb [Created 5m ago] (EXITED - attach to resurrect)",
    ].join("\n")
    const { runner } = fakeRunner((argv) =>
      argv.includes("list-sessions") ? { stdout: listing } : undefined,
    )
    const terminal = zellij({ runnerIn: () => runner })
    expect(await terminal.alive("tend-aaa", LAUNCH_VARIABLES)).toBe(true)
    expect(await terminal.alive("tend-bbb", LAUNCH_VARIABLES)).toBe(false)
    expect(await terminal.alive("tend-ccc", LAUNCH_VARIABLES)).toBe(false)
  })

  test("alive askers that overlap share one listing; a kill asks fresh", async () => {
    let answer = "tend-aaa [Created 2s ago]\ntend-bbb [Created 2s ago]"
    const { runner, calls } = fakeRunner((argv) =>
      argv.includes("list-sessions") ? { stdout: answer } : undefined,
    )
    const terminal = zellij({ runnerIn: () => runner, environmentDirectory: "/tmp/tend-test-env" })
    const listings = () => calls.filter((argv) => argv.includes("list-sessions")).length

    expect(await Promise.all([terminal.alive("tend-aaa", LAUNCH_VARIABLES), terminal.alive("tend-bbb", LAUNCH_VARIABLES), terminal.alive("tend-ccc", LAUNCH_VARIABLES)])).toEqual([true, true, false])
    expect(listings()).toBe(1)

    answer = "tend-bbb [Created 2s ago]"
    const listedBeforeKill = listings()
    await terminal.kill("tend-aaa", LAUNCH_VARIABLES)
    expect(listings()).toBe(listedBeforeKill + 1)
    expect(await terminal.alive("tend-aaa", LAUNCH_VARIABLES)).toBe(false)
  })

  test("no sessions at all reads as not alive, not as a failure", async () => {
    const { runner } = fakeRunner((argv) =>
      argv.includes("list-sessions")
        ? { exitCode: 1, stderr: "No active zellij sessions found." }
        : undefined,
    )
    expect(await zellij({ runnerIn: () => runner }).alive("tend-aaa", LAUNCH_VARIABLES)).toBe(false)
  })

  test("the no-active-sessions proof rejects contradictory extra output", async () => {
    const terminal = zellij({
      runnerIn: (): CommandRunner => ({
        run: async (argv) =>
          argv.includes("list-sessions")
            ? {
                exitCode: 1,
                stdout: "tend-aaa [Created 2s ago]",
                stderr: "No active zellij sessions found.\npermission denied",
              }
            : { exitCode: 0, stdout: "", stderr: "" },
      }),
    })

    await expect(terminal.alive("tend-aaa", LAUNCH_VARIABLES)).rejects.toThrow(
      /could not list sessions/,
    )
  })

  test("kill stops the session AND forgets its corpse", async () => {
    const { calls, runner } = fakeRunner((argv) =>
      argv.includes("list-sessions") ? { stdout: "" } : undefined,
    )
    await zellij({ runnerIn: () => runner }).kill("tend-aaa", LAUNCH_VARIABLES)
    const subcommands = calls.map((argv) => argv[1])
    expect(subcommands).toContain("kill-session")
    expect(subcommands).toContain("delete-session")
  })

  test("a kill that leaves the session standing is a loud failure", async () => {
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("list-sessions")) return { stdout: "tend-aaa [Created 2s ago]" }
      return { exitCode: 1, stderr: "refused" }
    })
    await expect(zellij({ runnerIn: () => runner }).kill("tend-aaa", LAUNCH_VARIABLES)).rejects.toThrow(
      /tend-aaa/,
    )
  })

  test("retirement rejects when failed deletion leaves a resurrectable corpse", async () => {
    let id = ""
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("--create-background")) return undefined
      if (argv.includes("delete-session")) {
        return { exitCode: 2, stderr: "delete denied" }
      }
      if (argv.includes("list-sessions")) {
        return { stdout: `${id} (EXITED - attach to resurrect)` }
      }
      return undefined
    })
    const operation = zellij({ runnerIn: () => runner }).spawn({ executable: "/bin/sh" }, LAUNCH_VARIABLES)
    id = await operation.result

    await expect(operation.retire()).rejects.toThrow(/delete denied/)
  })

  test("attach answers the argv the app's PTY runs, private universe included", () => {
    const command = zellij().attach("tend-aaa")
    expect(command.argv).toEqual(["zellij", "attach", "tend-aaa"])
    expect(command.env?.ZELLIJ_SOCKET_DIR).toMatch(/^\/tmp\/tend-zellij-\d+$/)
  })
})

describe("tmux", () => {
  test("declares its id", () => {
    expect(tmux().id).toBe("tmux")
  })

  test("spawn creates a detached session on the private socket", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-tmux-env-test-"),
    )
    const { calls, runner } = fakeRunner((argv) =>
      argv.includes("has-session") ? { exitCode: 1 } : undefined,
    )
    const terminal = tmux({ runnerIn: () => runner, environmentDirectory })
    const secret = "credential-'line\ntwo"
    try {
      const id = await terminal.spawn({
        executable: "/bin/zsh",
        args: ["-lc", "echo hi"],
        cwd: "/tmp/work",
        env: {
          GH_PAGER: "pager-credential",
          TEND_SESSION_TOKEN: secret,
        },
      }, LAUNCH_VARIABLES).result
      expect(id.startsWith("tend-")).toBe(true)
      const [argv] = calls
      expect(argv[0]).toBe("tmux")
      expect(argv[1]).toBe("-L")
      expect(argv[2]).toMatch(/^tend-\d+$/)
      expect(argv).toContain("new-session")
      expect(argv).toContain("-d")
      expect(argv).toContain("-s")
      expect(argv[argv.indexOf("-s") + 1]).toBe(id)
      expect(argv[argv.indexOf("-c") + 1]).toBe("/tmp/work")
      expect(argv).not.toContain("-e")
      const serializedArgv = argv.join("\0")
      expect(serializedArgv).not.toContain("GH_PAGER")
      expect(serializedArgv).not.toContain("TEND_SESSION_TOKEN")
      expect(serializedArgv).not.toContain("pager-credential")
      expect(serializedArgv).not.toContain(secret)
      const wrapperPath = `${environmentDirectory}/${id}.sh`
      expect(argv.slice(argv.indexOf("--") + 1)).toEqual([
        wrapperPath,
        "/bin/zsh",
        "-lc",
        "echo hi",
      ])
      expect(await readFile(wrapperPath, "utf8")).toContain(
        `TEND_SESSION_TOKEN=credential-'"'"'line\ntwo`,
      )
      const wrapperStat = await lstat(wrapperPath)
      expect(wrapperStat.mode & 0o7777).toBe(0o700)
      expect(wrapperStat.nlink).toBe(1)

      await terminal.kill(id, LAUNCH_VARIABLES)
      expect(await Bun.file(wrapperPath).exists()).toBe(false)
    } finally {
      await rm(environmentDirectory, { recursive: true, force: true })
    }
  })

  const thrownSpawnFailure = new Error("spawn transport failed")
  test.each([
    {
      name: "a thrown spawn",
      failCreate: (): CommandResult => {
        throw thrownSpawnFailure
      },
      expectFailure: async (result: Promise<string>) => {
        await expect(result).rejects.toBe(thrownSpawnFailure)
      },
    },
    {
      name: "a rejected spawn",
      failCreate: (): CommandResult => ({
        exitCode: 1,
        stdout: "",
        stderr: "create rejected",
      }),
      expectFailure: async (result: Promise<string>) => {
        await expect(result).rejects.toThrow(/create rejected/)
      },
    },
  ])("$name removes its credential wrapper", async (failureCase) => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-tmux-failed-spawn-"),
    )
    let wrapperContainedSecret = false
    const calls: string[][] = []
    const operation = tmux({
      runnerIn: (): CommandRunner => ({
        run: async (argv) => {
          calls.push([...argv])
          if (argv.includes("new-session")) {
            const wrapperNames = await readdir(environmentDirectory)
            expect(wrapperNames).toHaveLength(1)
            wrapperContainedSecret = (
              await readFile(
                join(environmentDirectory, wrapperNames[0]!),
                "utf8",
              )
            ).includes("credential")
            return failureCase.failCreate()
          }
          return {
            exitCode: argv.includes("has-session") ? 1 : 0,
            stdout: "",
            stderr: "",
          }
        },
      }),
      environmentDirectory,
    }).spawn({
      executable: "/bin/sh",
      env: { TEND_SESSION_TOKEN: "credential" },
    }, LAUNCH_VARIABLES)

    try {
      await failureCase.expectFailure(operation.result)
      expect(wrapperContainedSecret).toBe(true)
      expect(calls.some((argv) => argv.includes("kill-session"))).toBe(true)
      expect(calls.some((argv) => argv.includes("has-session"))).toBe(true)
      expect(await readdir(environmentDirectory)).toEqual([])
    } finally {
      await rm(environmentDirectory, { recursive: true, force: true })
    }
  })

  test.each([
    {
      name: "the session is still alive",
      verification: { exitCode: 0, stdout: "", stderr: "" },
      expectedFailure: /cleanup rejected/,
    },
    {
      name: "absence verification fails",
      verification: {
        exitCode: 2,
        stdout: "",
        stderr: "verification failed",
      },
      expectedFailure: /verification failed/,
    },
  ])(
    "a rejected spawn preserves its wrapper when $name",
    async ({ verification, expectedFailure }) => {
      const environmentDirectory = await mkdtemp(
        join(tmpdir(), "tend-tmux-unverified-spawn-"),
      )
      const { calls, runner } = fakeRunner((argv) => {
        if (argv.includes("new-session")) {
          return { exitCode: 1, stderr: "create rejected" }
        }
        if (argv.includes("kill-session")) {
          return { exitCode: 1, stderr: "cleanup rejected" }
        }
        if (argv.includes("has-session")) return verification
        return undefined
      })
      const operation = tmux({ runnerIn: () => runner, environmentDirectory }).spawn({
        executable: "/bin/sh",
        env: { TEND_SESSION_TOKEN: "credential" },
      }, LAUNCH_VARIABLES)

      try {
        await expect(operation.result).rejects.toThrow(expectedFailure)
        const created = calls.find((argv) => argv.includes("new-session"))!
        const mintedId = created[created.indexOf("-s") + 1]!
        const killed = calls.find((argv) => argv.includes("kill-session"))!
        const inspected = calls.find((argv) => argv.includes("has-session"))!
        expect(killed[killed.indexOf("-t") + 1]).toBe(`=${mintedId}`)
        expect(inspected[inspected.indexOf("-t") + 1]).toBe(`=${mintedId}`)
        expect(await readdir(environmentDirectory)).toHaveLength(1)
      } finally {
        await rm(environmentDirectory, { recursive: true, force: true })
      }
    },
  )

  test("a launch without environment runs its executable directly", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-tmux-plain-spawn-"),
    )
    const { calls, runner } = fakeRunner()
    try {
      await tmux({ runnerIn: () => runner, environmentDirectory }).spawn({
        executable: "/bin/sh",
        args: ["-c", "echo hi"],
      }, LAUNCH_VARIABLES).result
      const create = calls.find((argv) => argv.includes("new-session"))!
      expect(create.slice(create.indexOf("--") + 1)).toEqual([
        "/bin/sh",
        "-c",
        "echo hi",
      ])
      expect(await readdir(environmentDirectory)).toEqual([])
    } finally {
      await rm(environmentDirectory, { recursive: true, force: true })
    }
  })

  test("a failed kill that leaves the session alive preserves its credential wrapper", async () => {
    const environmentDirectory = await mkdtemp(
      join(tmpdir(), "tend-tmux-live-wrapper-"),
    )
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("kill-session")) {
        return { exitCode: 1, stderr: "kill rejected" }
      }
      if (argv.includes("has-session")) return { exitCode: 0 }
      return undefined
    })
    const terminal = tmux({ runnerIn: () => runner, environmentDirectory })
    try {
      const id = await terminal.spawn({
        executable: "/bin/sh",
        env: { TEND_SESSION_TOKEN: "credential" },
      }, LAUNCH_VARIABLES).result
      const wrapperPath = `${environmentDirectory}/${id}.sh`

      await expect(terminal.kill(id, LAUNCH_VARIABLES)).rejects.toThrow(/kill rejected/)
      expect(await Bun.file(wrapperPath).exists()).toBe(true)
    } finally {
      await rm(environmentDirectory, { recursive: true, force: true })
    }
  })

  test("alive asks has-session with an exact-match target", async () => {
    const { calls, runner } = fakeRunner((argv) =>
      argv.includes("has-session") && argv.includes("=tend-aaa")
        ? { exitCode: 0 }
        : { exitCode: 1 },
    )
    const terminal = tmux({ runnerIn: () => runner })
    expect(await terminal.alive("tend-aaa", LAUNCH_VARIABLES)).toBe(true)
    expect(await terminal.alive("tend-bbb", LAUNCH_VARIABLES)).toBe(false)
    expect(calls[0]).toContain("has-session")
  })

  test("kill removes the session and verifies it gone", async () => {
    let killed = false
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("kill-session")) {
        killed = true
        return { exitCode: 0 }
      }
      if (argv.includes("has-session")) {
        return { exitCode: killed ? 1 : 0 }
      }
      return undefined
    })
    await tmux({ runnerIn: () => runner }).kill("tend-aaa", LAUNCH_VARIABLES)
    expect(killed).toBe(true)
  })

  test("killing an absent session is a successful no-op", async () => {
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("kill-session")) {
        return { exitCode: 1, stderr: "can't find session" }
      }
      if (argv.includes("has-session")) return { exitCode: 1 }
      return undefined
    })
    await expect(tmux({ runnerIn: () => runner }).kill("tend-gone", LAUNCH_VARIABLES)).resolves.toBeUndefined()
  })

  test("attach answers the argv the app's PTY runs", () => {
    const command = tmux().attach("tend-aaa")
    expect(command.argv[0]).toBe("tmux")
    expect(command.argv).toContain("attach-session")
    expect(command.argv).toContain("=tend-aaa")
  })
})


const tmuxPath = Bun.which("tmux")
const tmuxPresent = tmuxPath !== null

describe.if(tmuxPresent)("tmux against the real binary", () => {
  test("spawn preserves an explicit PATH when tmux updates PATH from its client", async () => {
    if (tmuxPath === null) throw new Error("tmux is unavailable")
    const directory = await mkdtemp("/tmp/tt-")
    const output = join(directory, "environment")
    const socketName = `tend-test-${crypto.randomUUID().slice(0, 13)}`
    const clientPath = tmuxPath.slice(0, tmuxPath.lastIndexOf("/"))
    const launchPath = "/tend/program-adapters:/agent/bin"
    const parentPath = "/agent/bin"
    const calls: string[][] = []
    const realRunner = makeCommandRunner({
      PATH: clientPath,
      TMUX_TMPDIR: directory,
    })
    const runner: CommandRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return realRunner.run([
          argv[0]!,
          argv[1]!,
          socketName,
          ...argv.slice(3),
        ])
      },
    }
    const terminal = tmux({
      runnerIn: () => runner,
      environmentDirectory: join(directory, "wrappers"),
    })
    let id: string | undefined

    try {
      const keeper = await realRunner.run([
        "tmux",
        "-L",
        socketName,
        "new-session",
        "-d",
        "-s",
        "keeper",
        "--",
        "/bin/sh",
        "-c",
        "/bin/sleep 30",
      ])
      expect(keeper.stderr).toBe("")
      expect(keeper.exitCode).toBe(0)
      const configured = await realRunner.run([
        "tmux",
        "-L",
        socketName,
        "set-option",
        "-g",
        "update-environment",
        "PATH",
      ])
      expect(configured.stderr).toBe("")
      expect(configured.exitCode).toBe(0)

      id = await terminal.spawn({
        executable: "/bin/sh",
        args: [
          "-c",
          '/usr/bin/env > "${1}.tmp"; /bin/mv "${1}.tmp" "$1"; /bin/sleep 30',
          "tend-tmux-env-probe",
          output,
        ],
        env: { PATH: launchPath, TEND_PI_PARENT_PATH: parentPath },
      }, LAUNCH_VARIABLES).result

      const create = calls.find((argv) => argv.includes("new-session"))
      expect(create).toBeDefined()
      const serializedCreate = create!.join("\0")
      expect(serializedCreate).not.toContain("TEND_PI_PARENT_PATH")
      expect(serializedCreate).not.toContain(launchPath)
      expect(serializedCreate).not.toContain(parentPath)
      const metadata = await realRunner.run([
        "tmux",
        "-L",
        socketName,
        "show-environment",
        "-t",
        `=${id}`,
      ])
      expect(metadata.exitCode).toBe(0)
      expect(metadata.stdout).not.toContain("TEND_PI_PARENT_PATH")
      expect(metadata.stdout).not.toContain(launchPath)
      expect(metadata.stdout).not.toContain(parentPath)
      while (!(await Bun.file(output).exists())) {
        await Bun.sleep(10)
      }
      const environment = (await readFile(output, "utf8")).split("\n")
      expect(environment).toContain(`PATH=${launchPath}`)
      expect(environment).toContain(`TEND_PI_PARENT_PATH=${parentPath}`)
    } finally {
      if (id !== undefined) await terminal.kill(id, LAUNCH_VARIABLES).catch(() => undefined)
      await realRunner
        .run(["tmux", "-L", socketName, "kill-server"])
        .catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  }, 15_000)

  test("spawn → alive → kill → not alive, finding tmux on the launch PATH", async () => {
    if (tmuxPath === null) throw new Error("tmux is unavailable")
    const launch = { PATH: `${dirname(tmuxPath)}:/usr/bin:/bin` }
    const terminal = tmux()
    const id = await terminal.spawn({
      executable: "/bin/sh",
      args: ["-c", "sleep 30"],
    }, launch).result
    try {
      expect(await terminal.alive(id, launch)).toBe(true)
    } finally {
      await terminal.kill(id, launch)
    }
    expect(await terminal.alive(id, launch)).toBe(false)
  }, 15_000)
})
