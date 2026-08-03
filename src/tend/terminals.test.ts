import { describe, expect, test } from "bun:test"

import { tmux, zellij, type CommandResult } from "./terminals"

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

describe("zellij", () => {
  test("declares its id — the string move compares", () => {
    expect(zellij().id).toBe("zellij")
  })

  test("spawn creates a detached background session from a KDL layout", async () => {
    const { calls, runner } = fakeRunner()
    const terminal = zellij({ runner })
    const id = await terminal.spawn({
      executable: "/bin/zsh",
      args: ["-lc", "echo hi"],
      cwd: "/tmp/work",
      env: { GH_PAGER: "cat" },
    })
    expect(id.startsWith("tend-")).toBe(true)
    const [argv] = calls
    expect(argv[0]).toBe("zellij")
    expect(argv).toContain("--layout-string")
    expect(argv).toContain("attach")
    expect(argv).toContain("--create-background")
    expect(argv[argv.length - 1]).toBe(id)
    const layout = argv[argv.indexOf("--layout-string") + 1]
    /* Env rides an env-wrapper because KDL has no env attribute. */
    expect(layout).toContain('command="/usr/bin/env"')
    expect(layout).toContain('"GH_PAGER=cat"')
    expect(layout).toContain('"/bin/zsh"')
    expect(layout).toContain('cwd="/tmp/work"')
    expect(layout).toContain("show_startup_tips false")
  })

  test("a plain launch runs its executable directly", async () => {
    const { calls, runner } = fakeRunner()
    await zellij({ runner }).spawn({ executable: "/bin/sh" })
    const layout = calls[0][calls[0].indexOf("--layout-string") + 1]
    expect(layout).toContain('command="/bin/sh"')
    expect(layout).not.toContain("/usr/bin/env")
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
      zellij({ runner }).spawn({ executable: "/bin/sh" }),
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
      zellij({ runner }).spawn({ executable: "/bin/sh" }),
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
    })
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
    /* Env rides the same env-wrapper as zellij — one convention, no
       tmux-version-dependent -e flags. */
    const tail = argv.slice(argv.indexOf("--") + 1)
    expect(tail).toEqual(["/usr/bin/env", "GH_PAGER=cat", "/bin/zsh", "-lc", "echo hi"])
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
    })
    try {
      expect(await terminal.alive(id)).toBe(true)
    } finally {
      await terminal.kill(id)
    }
    expect(await terminal.alive(id)).toBe(false)
  }, 15_000)
})
