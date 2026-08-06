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
import { join } from "node:path"

import {
  tmux,
  zellij,
  type CommandResult,
  type CommandRunner,
} from "./terminals"

/** A runner that answers from a script and records every argv it saw. */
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

const adapterCases = [
  {
    name: "zellij",
    make: (runner: CommandRunner) => zellij({ runner }),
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
    make: (runner: CommandRunner) => tmux({ runner }),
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

describe.each(adapterCases)("$name retirable spawn contract", (adapterCase) => {
  test("retire before start prevents the create command", async () => {
    const { calls, runner } = fakeRunner(adapterCase.absent)
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })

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
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })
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
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })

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
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })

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
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })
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
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })

    await operation.result
    await expect(operation.retire()).resolves.toBeUndefined()
  })

  test("a rejected cleanup plus failed verification rejects", async () => {
    const { runner } = fakeRunner((argv) => {
      if (adapterCase.isCreate(argv)) return undefined
      return { exitCode: 2, stderr: "permission denied" }
    })
    const operation = adapterCase.make(runner).spawn({ executable: "/bin/sh" })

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
    }).spawn({ executable: "/bin/sh" })

    await operation.result
    await expect(operation.retire()).rejects.toThrow(
      /verification transport failed/,
    )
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
    const terminal = zellij({ runner, environmentDirectory })
    const secret = "credential-'line\ntwo"
    const id = await terminal.spawn({
      executable: "/bin/zsh",
      args: ["-lc", "echo hi"],
      cwd: "/tmp/work",
      env: { GH_PAGER: "cat", TEND_SESSION_TOKEN: secret },
    }).result
    expect(id.startsWith("tend-")).toBe(true)
    const [argv] = calls
    expect(argv[0]).toBe("zellij")
    expect(argv).toContain("--layout-string")
    expect(argv).toContain("attach")
    expect(argv).toContain("--create-background")
    expect(argv[argv.length - 1]).toBe(id)
    const layout = argv[argv.indexOf("--layout-string") + 1]
    /* KDL persists only a private wrapper path: neither the credential nor
       `/usr/bin/env KEY=value` enters argv/resurrection state. */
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
    expect(wrapperStat.mode & 0o077).toBe(0)
    expect(await readFile(wrapperPath, "utf8")).toContain(
      `TEND_SESSION_TOKEN=credential-'"'"'line\ntwo`,
    )

    await terminal.kill(id)
    expect(await Bun.file(wrapperPath).exists()).toBe(false)
    await rmdir(environmentDirectory)
  })

  test("a plain launch runs its executable directly", async () => {
    const { calls, runner } = fakeRunner()
    await zellij({ runner }).spawn({ executable: "/bin/sh" }).result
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
      zellij({ runner, environmentDirectory }).spawn({
        executable: "/bin/sh",
        env: { TEND_SESSION_TOKEN: "credential" },
      }).result,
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
        zellij({ runner: fakeRunner().runner, environmentDirectory }).spawn({
          executable: "/bin/sh",
          env: { TEND_SESSION_TOKEN: "credential" },
        }).result,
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
      runner: {
        run: async () => {
          const [wrapperName] = await readdir(environmentDirectory)
          wrapperContainedSecret = (
            await readFile(join(environmentDirectory, wrapperName!), "utf8")
          ).includes(secret)
          throw spawnFailure
        },
      },
      environmentDirectory,
    }).spawn({
      executable: "/bin/sh",
      env: { TEND_SESSION_TOKEN: secret },
    })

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
      runner: {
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
      },
      environmentDirectory,
    }).spawn({
      executable: "/bin/sh",
      env: { TEND_SESSION_TOKEN: "credential" },
    })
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
      zellij({ runner }).spawn({ executable: "/bin/sh" }).result,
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
      zellij({ runner }).spawn({ executable: "/bin/sh" }).result,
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
    const terminal = zellij({ runner })
    expect(await terminal.alive("tend-aaa")).toBe(true)
    expect(await terminal.alive("tend-bbb")).toBe(false)
    expect(await terminal.alive("tend-ccc")).toBe(false)
  })

  test("no sessions at all reads as not alive, not as a failure", async () => {
    const { runner } = fakeRunner((argv) =>
      argv.includes("list-sessions")
        ? { exitCode: 1, stderr: "No active zellij sessions found." }
        : undefined,
    )
    expect(await zellij({ runner }).alive("tend-aaa")).toBe(false)
  })

  test("the no-active-sessions proof rejects contradictory extra output", async () => {
    const terminal = zellij({
      runner: {
        run: async (argv) =>
          argv.includes("list-sessions")
            ? {
                exitCode: 1,
                stdout: "tend-aaa [Created 2s ago]",
                stderr: "No active zellij sessions found.\npermission denied",
              }
            : { exitCode: 0, stdout: "", stderr: "" },
      },
    })

    await expect(terminal.alive("tend-aaa")).rejects.toThrow(
      /could not list sessions/,
    )
  })

  test("kill stops the session AND forgets its corpse", async () => {
    const { calls, runner } = fakeRunner((argv) =>
      argv.includes("list-sessions") ? { stdout: "" } : undefined,
    )
    await zellij({ runner }).kill("tend-aaa")
    const subcommands = calls.map((argv) => argv[1])
    expect(subcommands).toContain("kill-session")
    expect(subcommands).toContain("delete-session")
  })

  test("a kill that leaves the session standing is a loud failure", async () => {
    const { runner } = fakeRunner((argv) => {
      if (argv.includes("list-sessions")) return { stdout: "tend-aaa [Created 2s ago]" }
      return { exitCode: 1, stderr: "refused" }
    })
    await expect(zellij({ runner }).kill("tend-aaa")).rejects.toThrow(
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
    const operation = zellij({ runner }).spawn({ executable: "/bin/sh" })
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
    const { calls, runner } = fakeRunner()
    const terminal = tmux({ runner })
    const id = await terminal.spawn({
      executable: "/bin/zsh",
      args: ["-lc", "echo hi"],
      cwd: "/tmp/work",
      env: { GH_PAGER: "cat" },
    }).result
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
    /* tmux >= 3.2 carries the session environment in the session itself;
       the launched process argv never contains `/usr/bin/env` or an
       environment assignment. */
    expect(argv).toContain("-e")
    expect(argv).toContain("GH_PAGER=cat")
    const tail = argv.slice(argv.indexOf("--") + 1)
    expect(tail).toEqual(["/bin/zsh", "-lc", "echo hi"])
    expect(tail.join("\0")).not.toContain("GH_PAGER=cat")
  })

  test("alive asks has-session with an exact-match target", async () => {
    const { calls, runner } = fakeRunner((argv) =>
      argv.includes("has-session") && argv.includes("=tend-aaa")
        ? { exitCode: 0 }
        : { exitCode: 1 },
    )
    const terminal = tmux({ runner })
    expect(await terminal.alive("tend-aaa")).toBe(true)
    expect(await terminal.alive("tend-bbb")).toBe(false)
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
    await tmux({ runner }).kill("tend-aaa")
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
    await expect(tmux({ runner }).kill("tend-gone")).resolves.toBeUndefined()
  })

  test("attach answers the argv the app's PTY runs", () => {
    const command = tmux().attach("tend-aaa")
    expect(command.argv[0]).toBe("tmux")
    expect(command.argv).toContain("attach-session")
    expect(command.argv).toContain("=tend-aaa")
  })
})

/* ————— the real thing, where a binary stands ————— */

const tmuxPresent = Bun.which("tmux") !== null

describe.if(tmuxPresent)("tmux against the real binary", () => {
  test("spawn → alive → kill → not alive", async () => {
    const terminal = tmux()
    const id = await terminal.spawn({
      executable: "/bin/sh",
      args: ["-c", "sleep 30"],
    }).result
    try {
      expect(await terminal.alive(id)).toBe(true)
    } finally {
      await terminal.kill(id)
    }
    expect(await terminal.alive(id)).toBe(false)
  }, 15_000)
})
