import { describe, expect, test } from "bun:test"
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createSshConnectionPool,
  createBunSshProcessRunner,
  createSshProcessRetirer,
  resolveSshIdentity,
  type SshCommandResult,
  type SshCommandRunner,
  type SshProcess,
  type SshProcessRunner,
} from "./machine-ssh"
import { createRemoteDaemonProvisioner } from "./machine-provisioner"

test("rejected SSH exit observation remains a custody failure after TERM and KILL", async () => {
  const kills: string[] = []
  const observationFailure = new Error("exit observation failed")
  const retire = createSshProcessRetirer(async () => {})
  const process: SshProcess = {
    exited: Promise.reject(observationFailure),
    kill: (signal = "SIGTERM") => {
      kills.push(signal)
    },
  }

  const retirement = retire(process)
  await expect(retirement).rejects.toThrow(
    "An SSH process could not be stopped.",
  )
  const failure = await retirement.catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(AggregateError)
  expect((failure as AggregateError).errors).toEqual([observationFailure])
  expect(kills).toEqual(["SIGTERM", "SIGKILL"])
})

test("the production runner carries stdin as bytes and exposes supervised process exit", async () => {
  const production = createBunSshProcessRunner()
  const answer = await production.run(["/bin/cat"], {
    stdin: new Uint8Array([0, 1, 2, 127]),
  })
  expect(answer.exitCode).toBe(0)
  expect(Buffer.from(answer.stdout, "latin1")).toEqual(
    Buffer.from([0, 1, 2, 127]),
  )
  expect(answer.stderr).toBe("")

  const process = production.spawn(["/usr/bin/true"])
  await expect(process.exited).resolves.toBe(0)
})

test("the production runner kills and joins a TERM-ignoring output overflow", async () => {
  const production = createBunSshProcessRunner({ maximumOutputBytes: 16 })

  await expect(
    production.run([
      "/bin/sh",
      "-c",
      "trap '' TERM; while :; do printf 'overflow'; done",
    ]),
  ).rejects.toThrow("The SSH command produced too much output.")
})

test("the production runner rejects after a bounded post-KILL wait when exit never settles", async () => {
  const kills: string[] = []
  const neverExits = new Promise<number>(() => {})
  const production = createBunSshProcessRunner({
    maximumOutputBytes: 16,
    sleep: async () => {},
    spawnCommand: () => ({
      stdout: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(17))
          controller.close()
        },
      }),
      stderr: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close()
        },
      }),
      exited: neverExits,
      kill: (signal = "SIGTERM") => {
        kills.push(signal)
      },
    }),
  })

  await expect(production.run(["ssh", "held"])).rejects.toThrow(
    "An SSH process could not be stopped.",
  )
  expect(kills).toEqual(["SIGTERM", "SIGKILL"])
})

test("the production runner reports actual spawned-process exit after SIGKILL", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-ssh-process-"))
  const readyPath = join(directory, "ready")
  const production = createBunSshProcessRunner()
  const child = production.spawn([
    "/bin/sh",
    "-c",
    `trap '' TERM
: > "$1"
while :; do sleep 1; done`,
    "tend-ssh-process",
    readyPath,
  ])
  let didExit = false
  const joined = child.exited.then((exitCode) => {
    didExit = true
    return exitCode
  })

  try {
    for (
      let attempt = 0;
      !(await Bun.file(readyPath).exists()) && attempt < 100;
      attempt += 1
    ) {
      await Bun.sleep(2)
    }
    expect(await Bun.file(readyPath).exists()).toBe(true)

    child.kill("SIGTERM")
    await Bun.sleep(20)
    expect(didExit).toBe(false)

    child.kill("SIGKILL")
    await joined
    expect(didExit).toBe(true)
  } finally {
    child.kill("SIGKILL")
    await child.exited.catch(() => undefined)
    await unlink(readyPath).catch(() => undefined)
    await rmdir(directory)
  }
})

const runner = (
  answer: SshCommandResult = {
    exitCode: 0,
    stdout: "host dev-brian\nuser brian\nhostname 10.0.0.8\nport 22\n",
    stderr: "",
  },
) => {
  const calls: string[][] = []
  const commandRunner: SshCommandRunner = {
    run: async (argv) => {
      calls.push([...argv])
      return answer
    },
  }
  return { calls, runner: commandRunner }
}

describe("SSH machine identity", () => {
  test("identity is canonical user@hostname from ssh -G, never the alias", async () => {
    const first = runner()
    const second = runner({
      exitCode: 0,
      stdout: "user brian\nhostname 10.0.0.8\n",
      stderr: "",
    })

    expect(await resolveSshIdentity("dev-brian", first.runner)).toBe(
      "brian@10.0.0.8",
    )
    expect(await resolveSshIdentity("devbox-alias", second.runner)).toBe(
      "brian@10.0.0.8",
    )
    expect(first.calls).toEqual([["ssh", "-G", "--", "dev-brian"]])
    expect(second.calls).toEqual([["ssh", "-G", "--", "devbox-alias"]])
  })

  test("legitimate mixed-case OpenSSH directives do not block identity resolution", async () => {
    const fake = runner({
      exitCode: 0,
      stdout:
        "canonicalizePermittedcnames none\nuser brian\nhostname Dev.Internal\n",
      stderr: "",
    })

    await expect(resolveSshIdentity("dev-brian", fake.runner)).resolves.toBe(
      "brian@dev.internal",
    )
  })

  test("recognized OpenSSH directive names are case-insensitive", async () => {
    const fake = runner({
      exitCode: 0,
      stdout: "User brian\nHostName Dev.Internal\n",
      stderr: "",
    })

    await expect(resolveSshIdentity("dev-brian", fake.runner)).resolves.toBe(
      "brian@dev.internal",
    )
  })

  test.each([
    ["-oProxyCommand=oops", "option-shaped"],
    ["dev box", "whitespace"],
    ["dev\nbox", "control"],
    ["dev/box", "path"],
  ])("hostile host %s is refused before ssh (%s)", async (host) => {
    const fake = runner()
    await expect(resolveSshIdentity(host, fake.runner)).rejects.toThrow(
      "The SSH host could not be resolved.",
    )
    expect(fake.calls).toEqual([])
  })

  test.each([
    "hostname one\nhostname two\nuser brian\n",
    "hostname one\nHostName two\nuser brian\n",
    "hostname one\nuser brian\nuser root\n",
    "hostname one\nUser brian\nuser root\n",
    "hostname one\n",
    "user brian\n",
    "hostname one\nuser brian\nnot-a-setting\n",
    "hostname one\nuser bri\u0000an\n",
  ])("ambiguous or hostile ssh -G output is refused", async (stdout) => {
    const fake = runner({ exitCode: 0, stdout, stderr: "" })
    await expect(resolveSshIdentity("dev-brian", fake.runner)).rejects.toThrow(
      "The SSH host could not be resolved.",
    )
  })

  test("ssh failure is sanitized instead of reflecting hostile stderr", async () => {
    const fake = runner({
      exitCode: 255,
      stdout: "",
      stderr: "password=do-not-reflect\n/secret/private/path",
    })
    let error: Error | undefined
    try {
      await resolveSshIdentity("dev-brian", fake.runner)
    } catch (caught) {
      error = caught as Error
    }
    expect(error).toBeDefined()
    if (error === undefined) throw new Error("expected resolution to fail")
    expect(error.message).toBe("The SSH host could not be resolved.")
    expect(error.message).not.toContain("do-not-reflect")
    expect(error.message).not.toContain("/secret/private/path")
  })
})

describe("one supervised SSH master per machine", () => {
  test("canonical identity resolution is bounded before pool ownership", async () => {
    let resolutionSignal: AbortSignal | undefined
    let releaseResolution!: () => void
    const heldResolution = new Promise<void>((resolve) => {
      releaseResolution = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          resolutionSignal = options?.signal
          options?.signal?.addEventListener("abort", releaseResolution, {
            once: true,
          })
          await heldResolution
          return { exitCode: 255, stdout: "", stderr: "" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: Promise.resolve(0),
        kill: () => {},
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      remoteCommandTimeoutMs: 5,
    })

    const resolving = pool.connection("dev-brian")
    try {
      expect(resolutionSignal).toBeDefined()
      await expect(resolving).rejects.toThrow(
        "The SSH host could not be resolved.",
      )
      expect(resolutionSignal?.aborted).toBe(true)
    } finally {
      releaseResolution()
      await resolving.catch(() => undefined)
    }
    await pool.stop()
  })

  test("aliases resolving to one identity share one master and one short ControlPath", async () => {
    let finishMaster!: (exitCode: number) => void
    let ready = false
    const calls: string[][] = []
    const spawns: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: ready ? 0 : 255, stdout: "", stderr: "" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {
        ready = true
      },
    })

    const [first, second] = await Promise.all([
      pool.connection("dev-brian"),
      pool.connection("another-alias"),
    ])
    expect(first).toBe(second)
    await Promise.all([first.ensureMaster(), second.ensureMaster()])

    expect(spawns).toHaveLength(1)
    expect(spawns[0]).toContain("ControlMaster=yes")
    const controlPath = spawns[0][spawns[0].indexOf("-S") + 1]!
    expect(controlPath).toBe(first.controlPath)
    expect(controlPath.length).toBeLessThan(100)
    expect(controlPath).toMatch(/^\/tmp\/tend-ssh-501\/[0-9a-f]+\.ctl$/)

    await pool.stop()
    expect(calls.some((argv) => argv.includes("exit"))).toBe(true)
  })

  test.each(["ascii", "multibyte"] as const)(
    "a ControlPath exceeding the portable encoded-byte limit is refused before spawn (%s)",
    async (kind) => {
      const byteLength = (value: string): number =>
        new TextEncoder().encode(value).byteLength
      const prefix = `/tmp/tcp-${process.pid}-`
      const remainingBytes = 50 - byteLength(prefix)
      const suffix =
        kind === "ascii"
          ? "a".repeat(remainingBytes)
          : `${"é".repeat(Math.floor(remainingBytes / 2))}${
              remainingBytes % 2 === 0 ? "" : "a"
            }`
      const runtimeDirectory = `${prefix}${suffix}`
      let spawns = 0
      let finishMaster!: (exitCode: number) => void
      const transport: SshProcessRunner = {
        run: async (argv) =>
          argv[1] === "-G"
            ? {
                exitCode: 0,
                stdout: "hostname dev.internal\nuser brian\n",
                stderr: "",
              }
            : { exitCode: 0, stdout: "", stderr: "" },
        spawn: (): SshProcess => {
          spawns += 1
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        },
      }
      const pool = createSshConnectionPool({
        runner: transport,
        uid: process.getuid?.() ?? 0,
        runtimeDirectory,
      })
      const connection = await pool.connection("dev-brian")

      expect(byteLength(connection.controlPath)).toBe(87)
      if (kind === "multibyte") {
        expect(connection.controlPath.length).toBeLessThan(87)
      }
      try {
        let failure: unknown
        await connection.ensureMaster().catch((error: unknown) => {
          failure = error
        })
        expect(failure).toBeInstanceOf(Error)
        expect((failure as Error).message).toBe(
          'The machine "brian@dev.internal" is unreachable.',
        )
        expect((failure as Error).message).not.toContain(runtimeDirectory)
        expect(spawns).toBe(0)
      } finally {
        await pool.stop()
        await rmdir(runtimeDirectory).catch(() => undefined)
      }
    },
  )

  test("a master that exits before readiness fails promptly with joined custody", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExitJoined = false
    let checkAbortObserved = false
    let checkDrainSettled = false
    let checks = 0
    let startupWaitedMilliseconds = 0
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        checks += 1
        finishMaster(255)
        await new Promise<void>((resolve) => {
          const aborted = () => {
            checkAbortObserved = true
            resolve()
          }
          if (options?.signal?.aborted) {
            aborted()
          } else {
            options?.signal?.addEventListener("abort", aborted, { once: true })
          }
        })
        checkDrainSettled = true
        return {
          exitCode: 255,
          stdout: "",
          stderr: "secret startup diagnostics",
        }
      },
      spawn: (): SshProcess => ({
        exited: new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExitJoined = true
          return exitCode
        }),
        kill: (signal = "SIGTERM") => {
          signals.push(signal)
        },
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async (milliseconds) => {
        if (signals.length === 0) startupWaitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    try {
      let failure: unknown
      await connection.ensureMaster().catch((error: unknown) => {
        failure = error
      })

      expect(failure).toBeInstanceOf(Error)
      expect((failure as Error).message).toBe(
        'The machine "brian@dev.internal" is unreachable.',
      )
      expect((failure as Error).message).not.toContain(
        "secret startup diagnostics",
      )
      expect(checks).toBe(1)
      expect(startupWaitedMilliseconds).toBe(0)
      expect(checkAbortObserved).toBe(true)
      expect(checkDrainSettled).toBe(true)
      expect(signals).toEqual(["SIGTERM"])
      expect(masterExitJoined).toBe(true)
    } finally {
      await pool.stop()
    }
  })

  test("a master ready after twenty seconds is admitted within the bounded startup budget", async () => {
    let finishMaster!: (exitCode: number) => void
    let waitedMilliseconds = 0
    let checks = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checks += 1
          return {
            exitCode: waitedMilliseconds >= 20_000 ? 0 : 255,
            stdout: "",
            stderr: "",
          }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async (milliseconds) => {
        waitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    await connection.ensureMaster()

    expect(checks).toBeGreaterThan(8)
    expect(waitedMilliseconds).toBeGreaterThanOrEqual(20_000)
    expect(waitedMilliseconds).toBeLessThan(30_000)
    await pool.stop()
  })

  test("shutdown closes admission before draining the live master", async () => {
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const stopping = pool.stop()
    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await stopping
  })

  test("shutdown aborts and joins the underlying remote-command drain", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let remoteAborted!: () => void
    const abortObserved = new Promise<void>((resolve) => {
      remoteAborted = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          enteredRemote()
          options?.signal?.addEventListener("abort", remoteAborted, {
            once: true,
          })
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    let remoteSettled = false
    const remote = connection.runRemote(["never-settle"]).then(
      () => {
        remoteSettled = true
      },
      () => {
        remoteSettled = true
      },
    )
    await remoteEntered
    let stopped = false
    const stopping = pool.stop().then(() => {
      stopped = true
    })
    await abortObserved
    await Bun.sleep(0)

    expect(remoteSettled).toBe(true)
    expect(stopped).toBe(false)
    releaseRemote()
    await stopping
    await remote
  })

  test("an admitted remote command has a bounded deadline", async () => {
    let finishMaster!: (exitCode: number) => void
    let remoteSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          remoteSignal = options?.signal
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      remoteCommandTimeoutMs: 5,
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    await expect(connection.runRemote(["never-settle"])).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(remoteSignal?.aborted).toBe(true)
    await pool.stop()
  })

  test("caller cancellation aborts and joins an admitted remote command", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    let remoteSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'held-mutation'")) {
          remoteSignal = options?.signal
          enteredRemote()
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const caller = new AbortController()
    let settled = false
    const remote = connection
      .runRemote(["held-mutation"], {
        signal: caller.signal,
      })
      .finally(() => {
        settled = true
      })

    try {
      await remoteEntered
      caller.abort()
      await Bun.sleep(0)

      expect(remoteSignal?.aborted).toBe(true)
      expect(settled).toBe(false)
      releaseRemote()
      await expect(remote).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
    } finally {
      releaseRemote()
      await remote.catch(() => undefined)
      await pool.stop()
    }
  })

  test("provisioning joins a held mutation after its transaction lock is lost", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/t-l-")
    let finishMaster!: (exitCode: number) => void
    let finishLock!: (exitCode: number) => void
    let lockHeld = false
    let enteredMutation!: () => void
    const mutationEntered = new Promise<void>((resolve) => {
      enteredMutation = resolve
    })
    let releaseMutation!: () => void
    const mutationReleased = new Promise<void>((resolve) => {
      releaseMutation = resolve
    })
    let mutationSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check") || argv.includes("exit")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        const remote = argv.at(-1) ?? ""
        if (remote.includes("'uname' '-s'")) {
          return { exitCode: 0, stdout: "Linux\n", stderr: "" }
        }
        if (remote.includes("'uname' '-m'")) {
          return { exitCode: 0, stdout: "x86_64\n", stderr: "" }
        }
        if (remote.includes("'id' '-u'")) {
          return { exitCode: 0, stdout: "1000\n", stderr: "" }
        }
        if (remote.includes("'tend-user-environment-probe'")) {
          return {
            exitCode: 0,
            stdout: "tend-user-environment-ready\n",
            stderr: "",
          }
        }
        if (
          remote.includes("'tend-preflight'") ||
          remote.includes("'tend-prepare'") ||
          remote.includes("'tend-root-inspect'") ||
          remote.includes("'tend-recovery-mutation-check'")
        ) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (remote.includes("'tend-lock-inspect'")) {
          return {
            exitCode: 0,
            stdout: lockHeld ? "mine\n" : "missing\n",
            stderr: "",
          }
        }
        if (remote.includes("'tend-recover'")) {
          mutationSignal = options?.signal
          enteredMutation()
          await mutationReleased
          return { exitCode: 0, stdout: "missing\n", stderr: "" }
        }
        throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
      },
      spawn: (argv): SshProcess => {
        if ((argv.at(-1) ?? "").includes("'tend-lock-holder'")) {
          lockHeld = true
          return {
            exited: new Promise((resolve) => {
              finishLock = resolve
            }),
            kill: () => {
              lockHeld = false
              finishLock(0)
            },
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    const provisioner = createRemoteDaemonProvisioner({
      connection,
      buildId: "0.1.7",
      bunVersion: "1.3.5",
      localSocketPath: `${runtimeDirectory}/remote.sock`,
      readRuntimeArchive: async () => Bun.gzipSync(new Uint8Array([1])),
      readDaemonBundle: async () => new TextEncoder().encode("daemon"),
      sleep: async () => {},
    })
    let ensureSettled = false
    const ensuring = provisioner.ensure().finally(() => {
      ensureSettled = true
    })

    try {
      await mutationEntered
      lockHeld = false
      finishLock(70)
      await Bun.sleep(0)

      expect(mutationSignal?.aborted).toBe(true)
      expect(ensureSettled).toBe(false)
      releaseMutation()
      await expect(ensuring).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
    } finally {
      releaseMutation()
      await ensuring.catch(() => undefined)
      await pool.stop()
      await rmdir(runtimeDirectory)
    }
  })

  test("shutdown terminates and joins every admitted long-lived remote channel", async () => {
    let finishMaster!: (exitCode: number) => void
    let finishRemote!: (exitCode: number) => void
    const remoteKills: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishRemote = resolve
          }),
          kill: (signal = "SIGTERM") => {
            remoteKills.push(signal)
            finishRemote(0)
          },
        }
      },
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const remote = await connection.spawnRemote(["hold-open"])

    await pool.stop()

    expect(remoteKills).toEqual(["SIGTERM"])
    await expect(remote.exited).resolves.toBe(0)
  })

  test("a rejected remote-channel exit observation remains shutdown-owned", async () => {
    const observationFailure = new Error("exit observation failed")
    let finishMaster!: (exitCode: number) => void
    let rejectRemote!: (error: unknown) => void
    const remoteSignals: string[] = []
    const spawns: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise((_resolve, reject) => {
            rejectRemote = reject
          }),
          kill: (signal = "SIGTERM") => {
            remoteSignals.push(signal)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["hold-open"])

    rejectRemote(observationFailure)
    await Bun.sleep(0)

    const admissionFailure = await connection.ensureMaster().then(
      () => undefined,
      (error: unknown) => error,
    )
    const custodyFailure = await pool.stop().then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(admissionFailure).toBeInstanceOf(Error)
    expect((admissionFailure as Error).message).toBe(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toHaveLength(2)
    expect(states).toEqual(["reconnecting", "ready"])
    expect(custodyFailure).toBeInstanceOf(AggregateError)
    expect((custodyFailure as AggregateError).errors).toEqual([
      observationFailure,
    ])
    expect(remoteSignals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("shutdown fails boundedly when a remote channel survives SIGKILL", async () => {
    let finishMaster!: (exitCode: number) => void
    const remoteSignals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise(() => {}),
          kill: (signal = "SIGTERM") => remoteSignals.push(signal),
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["survive-kill"])

    await expect(pool.stop()).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(remoteSignals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("failed process retirement still joins registered drains for every stop caller", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let observedAbort!: () => void
    const abortObserved = new Promise<void>((resolve) => {
      observedAbort = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          enteredRemote()
          options?.signal?.addEventListener("abort", observedAbort, {
            once: true,
          })
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess =>
        argv.includes("-M")
          ? {
              exited: new Promise((resolve) => {
                finishMaster = resolve
              }),
              kill: () => finishMaster(0),
            }
          : { exited: new Promise(() => {}), kill: () => {} },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["hold-open"])
    const remote = connection.runRemote(["never-settle"]).catch(() => undefined)
    await remoteEntered

    const firstStop = pool.stop()
    const secondStop = pool.stop()
    let stopSettled = false
    const stopOutcome = firstStop.then(
      () => ({ ok: true as const, error: undefined }),
      (error: unknown) => {
        stopSettled = true
        return { ok: false as const, error }
      },
    )
    await abortObserved
    await Bun.sleep(0)
    const settledBeforeDrain = stopSettled
    releaseRemote()
    await remote
    const outcome = await stopOutcome

    expect(firstStop).toBe(secondStop)
    expect(settledBeforeDrain).toBe(false)
    expect(outcome.ok).toBe(false)
    expect((outcome.error as Error).message).toBe(
      "An SSH process could not be stopped.",
    )
  })

  test("a failed connection retirement still joins drains owned by another connection", async () => {
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    let remoteEntered!: () => void
    const enteredRemote = new Promise<void>((resolve) => {
      remoteEntered = resolve
    })
    const masterExits: Array<(exitCode: number) => void> = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          const host = argv.at(-1)
          return {
            exitCode: 0,
            stdout: `hostname ${host}.internal\nuser brian\n`,
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          remoteEntered()
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => masterExits.push(resolve)),
            kill: () => masterExits.shift()?.(0),
          }
        }
        return { exited: new Promise(() => {}), kill: () => {} }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
    })
    const failing = await pool.connection("one")
    const draining = await pool.connection("two")
    await failing.spawnRemote(["survive-kill"])
    const remote = draining.runRemote(["never-settle"]).catch(() => undefined)
    await enteredRemote

    let stopSettled = false
    const outcome = pool
      .stop()
      .then(
        () => ({ ok: true as const, error: undefined }),
        (error: unknown) => ({ ok: false as const, error }),
      )
      .finally(() => {
        stopSettled = true
      })
    await Bun.sleep(0)

    expect(stopSettled).toBe(false)
    releaseRemote()
    await remote
    const stopped = await outcome
    expect(stopped.ok).toBe(false)
    expect((stopped.error as Error).message).toBe(
      "An SSH process could not be stopped.",
    )
  })

  test("shutdown escalates a TERM-ignoring master and joins its actual exit", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExited = false
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        const exited = new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExited = true
          return exitCode
        })
        return {
          exited,
          kill: (signal = "SIGTERM") => {
            signals.push(signal)
            if (signal === "SIGKILL") finishMaster(137)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    await Promise.race([
      pool.stop(),
      Bun.sleep(100).then(() => {
        throw new Error("shutdown remained blocked on the TERM-ignoring master")
      }),
    ])

    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(masterExited).toBe(true)
  })

  test("failed master startup escalates and joins the spawned process", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExited = false
    let checks = 0
    let spawns = 0
    let startupWaitedMilliseconds = 0
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        checks += 1
        return { exitCode: 255, stdout: "", stderr: "not ready" }
      },
      spawn: (): SshProcess => {
        spawns += 1
        const exited = new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExited = true
          return exitCode
        })
        return {
          exited,
          kill: (signal = "SIGTERM") => {
            signals.push(signal)
            if (signal === "SIGKILL") finishMaster(137)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async (milliseconds) => {
        if (signals.length === 0) startupWaitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(checks).toBeGreaterThan(8)
    expect(startupWaitedMilliseconds).toBeGreaterThan(29_000)
    expect(startupWaitedMilliseconds).toBeLessThan(30_000)
    await Bun.sleep(0)
    expect(spawns).toBe(1)
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(masterExited).toBe(true)
    await pool.stop()
    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await Bun.sleep(0)
    expect(spawns).toBe(1)
  })

  test("shutdown refuses a master whose start was admitted but has not spawned", async () => {
    const spawns: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return { exited: Promise.resolve(0), kill: () => {} }
      },
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")

    const starting = connection.ensureMaster()
    await pool.stop()

    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toEqual([])
  })

  test("shutdown aborts and joins an admitted master check", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredCheck!: () => void
    const checkStarted = new Promise<void>((resolve) => {
      enteredCheck = resolve
    })
    let checkSignal: AbortSignal | undefined
    const calls: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checkSignal = options?.signal
          enteredCheck()
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    const starting = connection.ensureMaster()
    await checkStarted

    await Promise.race([
      pool.stop(),
      Bun.sleep(100).then(() => {
        throw new Error("shutdown remained blocked on the master check")
      }),
    ])

    expect(checkSignal?.aborted).toBe(true)
    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
    expect(states).toEqual(["reconnecting"])
  })

  test("every concurrent shutdown caller joins the admitted startup drain", async () => {
    let finishMaster!: (exitCode: number) => void
    let releaseCheck!: () => void
    let checkStarted!: () => void
    const checked = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    const enteredCheck = new Promise<void>((resolve) => {
      checkStarted = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checkStarted()
          await checked
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const starting = connection.ensureMaster()
    await enteredCheck

    const firstStop = pool.stop()
    let secondFinished = false
    const secondStop = pool.stop().then(() => {
      secondFinished = true
    })
    await Bun.sleep(0)

    expect(secondFinished).toBe(false)
    releaseCheck()
    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await Promise.all([firstStop, secondStop])
    expect(secondFinished).toBe(true)
  })

  test("an exited master reconnects with bounded backoff without another caller", async () => {
    const exits: Array<(exitCode: number) => void> = []
    const calls: string[][] = []
    const spawns: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((resolve) => exits.push(resolve)),
          kill: () => exits.at(-1)?.(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    await connection.forward(
      "/tmp/tend-ssh-501/channel.sock",
      "/tmp/tend-daemon-501/tend.sock",
    )
    expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)

    exits[0]!(255)
    for (let turn = 0; turn < 100 && spawns.length < 2; turn += 1) {
      await Bun.sleep(2)
    }
    expect(spawns).toHaveLength(2)
    expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(2)
    expect(states).toEqual([
      "reconnecting",
      "ready",
      "reconnecting",
      "reconnecting",
      "ready",
    ])
    await pool.stop()
  })

  test("a rejected master exit observation fails closed without assuming exit", async () => {
    const observationFailure = new Error("exit observation failed")
    let rejectMaster!: (error: unknown) => void
    const kills: string[] = []
    const spawns: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((_resolve, reject) => {
            rejectMaster = reject
          }),
          kill: (signal = "SIGTERM") => {
            kills.push(signal)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    rejectMaster(observationFailure)
    await Bun.sleep(0)

    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toHaveLength(1)
    expect(states).toEqual(["reconnecting", "ready", "reconnecting"])

    const stopped = pool.stop()
    await expect(stopped).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(kills).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a symlink-substituted ControlPath directory is refused before ssh starts", async () => {
    const parent = await mkdtemp(join(tmpdir(), "tend-ssh-hostile-"))
    const target = join(parent, "outside")
    const runtimeDirectory = join(parent, "runtime")
    await mkdir(target, { mode: 0o700 })
    await symlink(target, runtimeDirectory)
    let spawned = false
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        spawned = true
        return { exited: Promise.resolve(0), kill: () => {} }
      },
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    await expect(connection.ensureMaster()).rejects.toThrow(/unreachable/i)
    expect(spawned).toBe(false)

    await pool.stop()
    await unlink(runtimeDirectory)
    await rmdir(target)
    await rmdir(parent)
  })

  test("remote commands and attach argv join the master with exact shell-safe transport", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "ok", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const hostile = `$(touch /tmp/never) ' " ;`

    await connection.runRemote(["printf", "%s", hostile])
    const remote = calls.at(-1)!
    expect(remote.slice(0, 4)).toEqual([
      "ssh",
      "-S",
      connection.controlPath,
      "--",
    ])
    expect(remote[4]).toBe("dev-brian")
    expect(remote).toHaveLength(6)
    expect(remote[5]).toContain(`'$(touch /tmp/never) '"'"' " ;'`)

    const attach = connection.wrapAttach({
      argv: ["zellij", "attach", hostile],
      env: { ZELLIJ_SOCKET_DIR: "/tmp/tend-zellij-501" },
    })
    expect(attach.env).toBeUndefined()
    expect(attach.argv.slice(0, 5)).toEqual([
      "ssh",
      "-S",
      connection.controlPath,
      "--",
      "dev-brian",
    ])
    expect(attach.argv).toHaveLength(6)
    expect(attach.argv[5]).toContain("ZELLIJ_SOCKET_DIR")
    expect(attach.argv[5]).toContain(`'$(touch /tmp/never) '"'"' " ;'`)
    await pool.stop()
  })

  test("remote attach uses the user's existing login environment without changing it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-attach-env-"))
    const home = join(directory, "home")
    const bin = join(home, ".local", "bin")
    const configDirectory = join(home, ".config", "zellij")
    const profile = join(home, ".profile")
    const zellij = join(bin, "zellij")
    const config = join(configDirectory, "config.kdl")
    const sideEffect = join(directory, "never-created")
    const hostileSession = `tend-12345678-1234; touch ${sideEffect}`
    const profileContents = `export PATH="$HOME/.local/bin:$PATH"\nexport ZELLIJ_CONFIG_FILE="$HOME/.config/zellij/config.kdl"\n`
    const zellijContents = `#!/bin/sh
set -eu
printf '%s|%s|%s\n' "$ZELLIJ_SOCKET_DIR" "$(cat "$ZELLIJ_CONFIG_FILE")" "$*"
`
    const configContents = "user-zellij-config\n"
    await Promise.all([
      mkdir(bin, { recursive: true }),
      mkdir(configDirectory, { recursive: true }),
    ])
    await Promise.all([
      writeFile(profile, profileContents, { mode: 0o600 }),
      writeFile(zellij, zellijContents, { mode: 0o700 }),
      writeFile(config, configContents, { mode: 0o600 }),
    ])
    const snapshotUserSetup = async () => ({
      directories: await Promise.all(
        [
          home,
          join(home, ".local"),
          bin,
          join(home, ".config"),
          configDirectory,
        ].map(async (path) => (await readdir(path)).sort()),
      ),
      files: await Promise.all(
        [profile, zellij, config].map(async (path) => ({
          contents: await readFile(path, "utf8"),
          mode: (await stat(path)).mode & 0o777,
        })),
      ),
    })
    const userSetupBefore = await snapshotUserSetup()
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })

    try {
      const connection = await pool.connection("dev-brian")
      const attach = connection.wrapAttach({
        argv: ["zellij", "attach", hostileSession],
        env: { ZELLIJ_SOCKET_DIR: "/tmp/tend-zellij-501" },
      })
      const child = Bun.spawn(["/bin/sh", "-c", attach.argv[5]!], {
        env: {
          HOME: home,
          LOGNAME: "tend-test",
          PATH: "/usr/bin:/bin",
          SHELL: "/bin/sh",
          USER: "tend-test",
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [exitCode, stdout] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
      ])

      expect(exitCode).toBe(0)
      expect(stdout).toBe(
        `/tmp/tend-zellij-501|user-zellij-config|attach ${hostileSession}\n`,
      )
      expect(await Bun.file(sideEffect).exists()).toBe(false)
      expect(await snapshotUserSetup()).toEqual(userSetupBefore)
    } finally {
      await pool.stop()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("all contexts on a machine share one Unix-socket forward", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const local = "/tmp/tend-ssh-501/channel.sock"
    const remote = "/tmp/tend-daemon-501/tend.sock"

    await Promise.all([
      connection.forward(local, remote),
      connection.forward(local, remote),
    ])

    const forwards = calls.filter((argv) => argv.includes("forward"))
    expect(forwards).toHaveLength(1)
    expect(forwards[0]).toContain(`${local}:${remote}`)
    await pool.stop()
  })

  test("registering a forward after the master is ready installs it exactly once", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const local = "/tmp/tend-ssh-501/channel.sock"
    const remote = "/tmp/tend-daemon-501/tend.sock"

    await connection.ensureMaster()
    await Promise.all([
      connection.forward(local, remote),
      connection.forward(local, remote),
    ])

    const forwards = calls.filter((argv) => argv.includes("forward"))
    expect(forwards).toHaveLength(1)
    expect(forwards[0]).toContain(`${local}:${remote}`)
    await pool.stop()
  })

  test("shutdown joins an admitted late forward before it can launch", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const forwarding = connection.forward(
      "/tmp/tend-ssh-501/channel.sock",
      "/tmp/tend-daemon-501/tend.sock",
    )
    const stopping = pool.stop()

    await expect(forwarding).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await stopping
    expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
  })

  test("shutdown aborts and joins an admitted forward command", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredForward!: () => void
    const forwardStarted = new Promise<void>((resolve) => {
      enteredForward = resolve
    })
    let forwardSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          forwardSignal = options?.signal
          enteredForward()
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const forwarding = connection.forward(
      "/tmp/tend-ssh-501/channel.sock",
      "/tmp/tend-daemon-501/tend.sock",
    )
    await forwardStarted

    await Promise.race([
      pool.stop(),
      Bun.sleep(100).then(() => {
        throw new Error("shutdown remained blocked on the forward command")
      }),
    ])

    expect(forwardSignal?.aborted).toBe(true)
    await expect(forwarding).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
  })

  test("registration between the startup forward check and ready publication still installs", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    let releaseCheck!: () => void
    const checked = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          await checked
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")
    const startup = connection.ensureMaster()

    releaseCheck()
    await Promise.resolve()
    const forward = connection.forward(
      "/tmp/tend-ssh-501/channel.sock",
      "/tmp/tend-daemon-501/tend.sock",
    )
    await Promise.all([startup, forward])

    expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)
    await pool.stop()
  })

  test("a failed forward installation retires the master it just opened", async () => {
    let finishMaster!: (exitCode: number) => void
    let kills = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (argv.includes("forward")) {
          return { exitCode: 1, stdout: "", stderr: "refused" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => {
          kills += 1
          finishMaster(0)
        },
      }),
    }
    const pool = createSshConnectionPool({ runner: transport, uid: 501 })
    const connection = await pool.connection("dev-brian")

    await expect(
      connection.forward(
        "/tmp/tend-ssh-501/channel.sock",
        "/tmp/tend-daemon-501/tend.sock",
      ),
    ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
    expect(kills).toBe(1)

    await pool.stop()
  })

  test("an exit-255 channel failure retires the stale master before reconnecting", async () => {
    const exits: Array<(exitCode: number) => void> = []
    const kills: string[] = []
    let remoteCalls = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        remoteCalls += 1
        return { exitCode: 255, stdout: "", stderr: "lost" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => exits.push(resolve)),
        kill: (signal = "SIGTERM") => {
          kills.push(signal)
          exits.at(-1)?.(255)
        },
      }),
    }
    const pool = createSshConnectionPool({
      runner: transport,
      uid: 501,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    await expect(connection.runRemote(["true"])).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    for (let turn = 0; exits.length < 2 && turn < 100; turn += 1) {
      await Bun.sleep(2)
    }

    expect(remoteCalls).toBe(1)
    expect(kills).toContain("SIGTERM")
    expect(exits).toHaveLength(2)
    await pool.stop()
  })
})
