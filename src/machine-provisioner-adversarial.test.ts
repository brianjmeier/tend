import { describe, expect, test } from "bun:test"
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { SshConnection, SshCommandResult } from "./machine-ssh"
import {
  createRemoteDaemonProvisioner,
  GLIBC_LOADER_VERSION_AWK,
} from "./machine-provisioner"

const answer = (exitCode: number, stdout = ""): SshCommandResult => ({
  exitCode,
  stdout,
  stderr: "",
})

const connectionWith = (
  run: (
    argv: readonly string[],
  ) => SshCommandResult | Promise<SshCommandResult>,
  sharedLock: { token?: string } = {},
): {
  connection: SshConnection
  calls: string[][]
  activeLock: () => string | undefined
} => {
  const calls: string[][] = []
  return {
    calls,
    activeLock: () => sharedLock.token,
    connection: {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv) => {
        calls.push([...argv])
        if (argv[3] === "tend-root-inspect") return answer(0)
        if (argv[3] === "tend-lock-inspect") {
          return answer(
            0,
            sharedLock.token === undefined
              ? "missing\n"
              : sharedLock.token === argv[7]
                ? "mine\n"
                : "busy\n",
          )
        }
        return run(argv)
      },
      spawnRemote: async (argv) => {
        calls.push([...argv])
        const token = argv[7]!
        const owns = sharedLock.token === undefined
        if (owns) sharedLock.token = token
        let finishLock!: (code: number) => void
        const exited = owns
          ? new Promise<number>((resolve) => {
              finishLock = resolve
            })
          : Promise.resolve(75)
        return {
          exited,
          kill: () => {
            if (sharedLock.token === token) sharedLock.token = undefined
            if (owns) finishLock(0)
          },
        }
      },
      forward: async () => {},
      wrapAttach: (command) => command,
    },
  }
}

const provisionerFor = (connection: SshConnection) =>
  createRemoteDaemonProvisioner({
    connection,
    buildId: "0.1.7",
    bunVersion: "1.3.5",
    localSocketPath: "/tmp/tend-ssh-501/remote.sock",
    readRuntimeArchive: async () => Bun.gzipSync(new Uint8Array([1])),
    readDaemonBundle: async () => new TextEncoder().encode("daemon"),
    sleep: async () => {},
  })

const retainedRemoteHolderFixture = (
  stop: (
    argv: readonly string[],
    sharedLock: { token?: string },
  ) => SshCommandResult | Promise<SshCommandResult>,
) => {
  const sharedLock: { token?: string } = {}
  let forwards = 0
  let finishLocal!: (exitCode: number) => void
  const fake = connectionWith((argv) => {
    if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
    if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
    if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
    if (
      argv[3] === "tend-preflight" ||
      argv[3] === "tend-prepare" ||
      argv[3] === "tend-recovery-mutation-check" ||
      argv[3] === "tend-gc"
    ) {
      return answer(0)
    }
    if (argv[3] === "tend-recover") return answer(0, "valid\n")
    if (argv[0] === "curl") {
      return answer(
        0,
        JSON.stringify({
          protocolVersion: 1,
          daemonInstanceId: "remote",
          buildId: "0.1.7",
          status: "ready",
        }),
      )
    }
    if (argv[3] === "tend-lock-stop") return stop(argv, sharedLock)
    throw new Error(`unexpected command: ${argv.join(" ")}`)
  }, sharedLock)
  fake.connection.spawnRemote = async (argv) => {
    fake.calls.push([...argv])
    sharedLock.token = argv[7]
    return {
      exited: new Promise((resolve) => {
        finishLocal = resolve
      }),
      kill: () => finishLocal(0),
    }
  }
  fake.connection.forward = async () => {
    forwards += 1
  }
  return { fake, sharedLock, forwards: () => forwards }
}

const parseGlibcLoaderBanner = (banner: string) =>
  Bun.spawnSync({
    cmd: ["awk", GLIBC_LOADER_VERSION_AWK],
    env: { ...process.env, LC_ALL: "C" },
    stdin: new TextEncoder().encode(banner),
    stdout: "pipe",
    stderr: "pipe",
  })

describe("remote provision transaction invariants", () => {
  test.each([
    "ld.so (GNU libc) stable release version 2.25.\nCopyright notice\n",
    "ld.so (Ubuntu GLIBC 2.39-0ubuntu8) stable release version 2.39.\n",
    "ld.so (GNU libc) stable release version 10.0.\n",
  ])("the exact bounded loader banner accepts supported glibc: %s", (banner) => {
    expect(parseGlibcLoaderBanner(banner).exitCode).toBe(0)
  })

  test.each([
    "ld.so (GNU libc) stable release version 2.24.\n",
    "ld.so (GNU libc) stable release version 2.25. trailing\n",
    "not the loader version 99.99\n",
    "ld.so\tstable release version 2.25.\n",
    "ld.so stable release version 02.25.\n",
    `ld.so stable release version ${"9".repeat(33)}.0.\n`,
    `ld.so stable release version 2.25.\n${"x".repeat(4096)}`,
  ])("the exact bounded loader banner refuses malformed or unsupported input", (banner) => {
    expect(parseGlibcLoaderBanner(banner).exitCode).not.toBe(0)
  })

  test("the exact baseline-glibc runtime contract is proved before remote state is mutated", async () => {
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight") return answer(1)
      throw new Error(`mutation reached: ${argv.join(" ")}`)
    })

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" does not support Tend\'s Linux/x64 runtime.',
    )
    const preflight = fake.calls.find((argv) => argv[3] === "tend-preflight")
    expect(preflight?.[2]).toContain("sha256sum")
    expect(preflight?.[2]).toContain("stat -c")
    expect(preflight?.[2]).toContain("mv -T")
    expect(preflight?.[2]).toContain("find /proc/self -maxdepth 0 -printf")
    expect(preflight?.[2]).toContain("--unix-socket")
    expect(preflight?.[2]).toContain("sync -f /")
    expect(preflight?.[2]).toContain("kernel=$(uname -r)")
    expect(preflight?.[2]).toContain("part[1] == 3 && part[2] >= 10")
    expect(preflight?.[2]).toContain("grep -qw sse4_2 /proc/cpuinfo")
    expect(preflight?.[2]).toContain(
      "loader=/lib64/ld-linux-x86-64.so.2",
    )
    expect(preflight?.[2]).toContain(
      `LC_ALL=C "$loader" --version | LC_ALL=C awk '${GLIBC_LOADER_VERSION_AWK}' >/dev/null`,
    )
    expect(preflight?.[2]).not.toMatch(/\b(?:avx|avx2|musl)\b/)
    expect(preflight?.[2]).not.toMatch(/\b(?:head|date)\b/)
    expect(fake.calls.some((argv) => argv[3] === "tend-prepare")).toBe(false)
  })

  test("the shared remote transaction is locked before its re-probe and released only after health", async () => {
    let started = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[3] === "tend-lock-acquire" || argv[3] === "tend-lock-release") {
        return answer(0)
      }
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.7",
                status: "ready",
              }),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })

    await provisionerFor(fake.connection).ensure()

    const labels = fake.calls.map((argv) =>
      argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
    )
    const acquire = labels.indexOf("tend-lock-holder")
    const probes = labels
      .map((label, index) => (label === "curl" ? index : -1))
      .filter((index) => index >= 0)
    const artifact = labels.indexOf("tend-artifact-state")
    expect(acquire).toBeGreaterThan(0)
    expect(probes.some((index) => index > acquire && index < artifact)).toBe(true)
    expect(labels.filter((label) => label === "tend-lock-holder")).toHaveLength(1)
    expect(fake.activeLock()).toBeUndefined()
  })

  test("a lock holder that never publishes ownership is stopped without a same-token replacement", async () => {
    let holders = 0
    const holderSignals: string[] = []
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(1)
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      holders += 1
      let finish!: (code: number) => void
      return {
        exited: new Promise((resolve) => {
          finish = resolve
        }),
        kill: (signal = "SIGTERM") => {
          holderSignals.push(signal)
          if (signal === "SIGKILL") finish(0)
        },
      }
    }

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(holders).toBe(1)
    expect(holderSignals).toEqual(["SIGTERM", "SIGKILL"])
    expect(
      new Set(
        fake.calls
          .filter((argv) => argv[3] === "tend-lock-holder")
          .map((argv) => argv[7]),
    ).size,
    ).toBe(1)
  })

  test("a lock holder that survives SIGKILL makes provisioning reject truthfully", async () => {
    const holderSignals: string[] = []
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(1)
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      return {
        exited: new Promise(() => {}),
        kill: (signal = "SIGTERM") => holderSignals.push(signal),
      }
    }

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(holderSignals).toEqual(["SIGTERM", "SIGKILL"])
    expect(
      fake.calls.filter((argv) => argv[3] === "tend-lock-holder"),
    ).toHaveLength(1)
  })

  test("a lock holder is stopped when ownership inspection loses its transport", async () => {
    const holderSignals: string[] = []
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(1)
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const runRemote = fake.connection.runRemote.bind(fake.connection)
    fake.connection.runRemote = async (argv, options) => {
      if (argv[3] === "tend-lock-inspect") {
        throw new Error("the multiplexed transport was lost")
      }
      return runRemote(argv, options)
    }
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      let finish!: (code: number) => void
      return {
        exited: new Promise((resolve) => {
          finish = resolve
        }),
        kill: (signal = "SIGTERM") => {
          holderSignals.push(signal)
          finish(0)
        },
      }
    }

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      "the multiplexed transport was lost",
    )
    expect(holderSignals).toEqual(["SIGTERM"])
  })

  test("a stale exact lock owner is recovered without a lease or clock-based theft", async () => {
    const calls: string[][] = []
    let stale = true
    let ownedToken: string | undefined
    let started = false
    const connection: SshConnection = {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv) => {
        calls.push([...argv])
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-lock-inspect") {
          return answer(
            0,
            stale
              ? "stale\n"
              : ownedToken === undefined
                ? "missing\n"
                : ownedToken === argv[7]
                  ? "mine\n"
                  : "busy\n",
          )
        }
        if (argv[3] === "tend-lock-recover") {
          stale = false
          return answer(0)
        }
        if (argv[3] === "tend-recover") return answer(0, "missing\n")
        if (argv[0] === "curl") {
          return started
            ? answer(
                0,
                JSON.stringify({
                  protocolVersion: 1,
                  daemonInstanceId: "remote",
                  buildId: "0.1.7",
                  status: "ready",
                }),
              )
            : answer(7)
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-artifact-state") return answer(2)
        if (argv[3] === "tend-start") started = true
        return answer(0)
      },
      spawnRemote: async (argv) => {
        calls.push([...argv])
        const token = argv[7]!
        if (stale) {
          return { exited: Promise.resolve(75), kill: () => {} }
        }
        ownedToken = token
        let finish!: (code: number) => void
        return {
          exited: new Promise((resolve) => {
            finish = resolve
          }),
          kill: () => {
            ownedToken = undefined
            finish(0)
          },
        }
      },
      forward: async () => {},
      wrapAttach: (command) => command,
    }

    await provisionerFor(connection).ensure()

    const holders = calls.filter((argv) => argv[3] === "tend-lock-holder")
    const recovery = calls.find((argv) => argv[3] === "tend-lock-recover")
    expect(holders).toHaveLength(2)
    expect(holders[0]?.[2]).toContain("while :; do sleep 1; done")
    expect(holders[0]?.[2]).not.toMatch(/\b(?:lease|expires|date)\b/)
    expect(recovery?.[2]).toContain('"/proc/$pid/status"')
    expect(recovery?.[2]).toContain('"/proc/$pid/cmdline"')
    expect(ownedToken).toBeUndefined()

    const directory = await mkdtemp(join(tmpdir(), "tend-lock-holder-"))
    const fakeBin = join(directory, "bin")
    const lockRoot = join(directory, "state")
    const lockPath = join(lockRoot, "provision.lock")
    const token = "0123456789abcdef0123456789abcdef"
    const uid = String(process.getuid?.() ?? 0)
    await mkdir(fakeBin)
    await mkdir(lockRoot)
    await writeFile(
      join(fakeBin, "stat"),
      '#!/bin/sh\nprintf "%s\\n" "$TEND_TEST_UID"\n',
    )
    await writeFile(join(fakeBin, "sync"), "#!/bin/sh\nexit 0\n")
    await chmod(join(fakeBin, "stat"), 0o700)
    await chmod(join(fakeBin, "sync"), 0o700)
    const processHolder = Bun.spawn(
      [
        "sh",
        "-c",
        holders[0]![2]!,
        "tend-lock-holder",
        lockRoot,
        lockPath,
        uid,
        token,
      ],
      {
        env: {
          ...process.env,
          PATH: `${fakeBin}:/bin:/usr/bin`,
          TEND_TEST_UID: uid,
        },
        stdout: "ignore",
        stderr: "pipe",
      },
    )
    try {
      const holderDeadline = Date.now() + 10_000
      while (
        processHolder.exitCode === null &&
        Date.now() < holderDeadline
      ) {
        if (await Bun.file(lockPath).exists()) break
        await Bun.sleep(10)
      }
      if (!(await Bun.file(lockPath).exists())) {
        processHolder.kill("SIGKILL")
        await processHolder.exited
        const stderr = await new Response(processHolder.stderr).text()
        const entries = await readdir(lockRoot)
        throw new Error(
          `holder failed before locking; state=${entries.join(",")}; stderr=${stderr}`,
        )
      }
      processHolder.kill("SIGTERM")
      const exitCode = await Promise.race([
        processHolder.exited,
        Bun.sleep(1_500).then(() => undefined),
      ])
      if (exitCode === undefined) processHolder.kill("SIGKILL")
      await processHolder.exited
      expect(exitCode).toBe(0)
      expect(await Bun.file(lockPath).exists()).toBe(false)
    } finally {
      processHolder.kill("SIGKILL")
      await processHolder.exited.catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a proved orphan socket is recovered only under the exact transaction lock", async () => {
    let staleSocket = true
    let started = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.7",
                status: "ready",
              }),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(staleSocket ? 0 : 1)
      if (argv[3] === "tend-socket-recover") {
        staleSocket = false
        return answer(0)
      }
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })

    await expect(provisionerFor(fake.connection).ensure()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })

    const acquire = fake.calls.findIndex(
      (argv) => argv[3] === "tend-lock-holder",
    )
    const recover = fake.calls.findIndex(
      (argv) => argv[3] === "tend-socket-recover",
    )
    expect(acquire).toBeGreaterThanOrEqual(0)
    expect(recover).toBeGreaterThan(acquire)
    const recoveryScript = fake.calls[recover]?.[2]
    expect(recoveryScript).toContain('[ -S "$socket" ]')
    expect(recoveryScript).toContain('stat -c %u "$socket"')
    expect(recoveryScript).toContain('"/proc/$pid"')
    expect(recoveryScript).not.toContain("kill -")
    expect(staleSocket).toBe(false)
  })

  test("a live or unprovable socket occupant fails closed without activation", async () => {
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[3] === "tend-recovery-mutation-check") return answer(0)
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(0)
      if (argv[3] === "tend-socket-recover") return answer(1)
      throw new Error(`mutation reached: ${argv.join(" ")}`)
    })

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    const labels = fake.calls.map((argv) => argv[3] ?? argv[0]!)
    expect(labels.indexOf("tend-socket-recover")).toBeGreaterThan(
      labels.indexOf("tend-lock-holder"),
    )
    expect(labels).not.toContain("tend-artifact-state")
    expect(labels).not.toContain("tend-start")
  })

  test("a failed activation still releases the exact owner token", async () => {
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (
        argv[3] === "tend-preflight" ||
        argv[3] === "tend-prepare" ||
        argv[3] === "tend-lock-recover"
      ) {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-active-promote") return answer(1)
      return answer(0)
    })

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    const acquire = fake.calls.find((argv) => argv[3] === "tend-lock-holder")
    expect(acquire).toBeDefined()
    expect(fake.activeLock()).toBeUndefined()
  })

  test("provision failure remains first when joined lock release also fails", async () => {
    const primary = new Error("primary transaction failed")
    const cleanup = new Error("release cleanup failed")
    let transactionFailed = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") {
        transactionFailed = true
        throw primary
      }
      return answer(0)
    })
    const runRemote = fake.connection.runRemote.bind(fake.connection)
    fake.connection.runRemote = async (argv, options) => {
      if (transactionFailed && argv[3] === "tend-lock-inspect") {
        fake.calls.push([...argv])
        throw cleanup
      }
      return runRemote(argv, options)
    }

    let observed: unknown
    try {
      await provisionerFor(fake.connection).ensure()
    } catch (error) {
      observed = error
    }

    expect(observed).toBeInstanceOf(AggregateError)
    expect((observed as AggregateError).message).toBe(primary.message)
    expect((observed as AggregateError).errors).toEqual([primary, cleanup])
  })

  test("release succeeds when its token is gone and a validated successor owns the lock", async () => {
    const sharedLock: { token?: string } = {}
    const successor = "fedcba9876543210fedcba9876543210"
    let started = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.7",
                status: "ready",
              }),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    }, sharedLock)
    const spawnRemote = fake.connection.spawnRemote.bind(fake.connection)
    fake.connection.spawnRemote = async (argv) => {
      const token = argv[7]!
      const holder = await spawnRemote(argv)
      return {
        exited: holder.exited,
        kill: (signal) => {
          const releasedMine = sharedLock.token === token
          holder.kill(signal)
          if (releasedMine) sharedLock.token = successor
        },
      }
    }

    await expect(provisionerFor(fake.connection).ensure()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fake.activeLock()).toBe(successor)
    expect(
      fake.calls.filter((argv) => argv[3] === "tend-lock-stop"),
    ).toEqual([])
  })

  test("the exact remote lock stop fails closed before signalling ambiguous owners and re-proves survivors before KILL", async () => {
    const sharedLock: { token?: string } = {}
    let stopCommand: string[] | undefined
    let finishLocal!: (exitCode: number) => void
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (
        argv[3] === "tend-preflight" ||
        argv[3] === "tend-prepare" ||
        argv[3] === "tend-recovery-mutation-check" ||
        argv[3] === "tend-gc"
      ) {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[0] === "curl") {
        return answer(
          0,
          JSON.stringify({
            protocolVersion: 1,
            daemonInstanceId: "remote",
            buildId: "0.1.7",
            status: "ready",
          }),
        )
      }
      if (argv[3] === "tend-lock-stop") {
        stopCommand = [...argv]
        sharedLock.token = undefined
        return answer(0)
      }
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    }, sharedLock)
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      sharedLock.token = argv[7]
      return {
        exited: new Promise((resolve) => {
          finishLocal = resolve
        }),
        kill: () => finishLocal(0),
      }
    }

    await provisionerFor(fake.connection).ensure()
    if (stopCommand === undefined) throw new Error("lock stop was not issued")
    const command: string[] = stopCommand
    const stopScript = command[2]!
    const holderScript = command[8]!
    expect(command.slice(9)).toEqual(["/proc", "kill"])

    const token = "0123456789abcdef0123456789abcdef"
    const otherToken = "fedcba9876543210fedcba9876543210"
    const uid = String(process.getuid?.() ?? 0)
    const pid = "4242"
    type Fault =
      | "none"
      | "token"
      | "owner-uid"
      | "recorded-uid"
      | "mode"
      | "symlink"
      | "candidate-inode"
      | "pid-uid"
      | "cmdline"
    const runStop = async (
      fault: Fault,
      signalMode:
        | "term-success"
        | "identity-changes-after-term"
        | "kill-success"
        | "survive",
    ) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-lock-stop-"))
      const root = join(directory, "state")
      const lock = join(root, "provision.lock")
      const candidate = join(root, `provision.owner-${token}`)
      const procRoot = join(directory, "proc")
      const procPid = join(procRoot, pid)
      const fakeBin = join(directory, "bin")
      const signalLog = join(directory, "signals")
      const signalCommand = join(fakeBin, "signal")
      try {
        await mkdir(root)
        await mkdir(procRoot)
        await mkdir(procPid)
        await mkdir(fakeBin)
        const lineToken = fault === "token" ? otherToken : token
        const recordedUid = fault === "recorded-uid" ? "999999" : uid
        await writeFile(candidate, `${lineToken} ${pid} ${recordedUid}\n`, {
          mode: 0o600,
        })
        await link(candidate, lock)
        if (fault === "mode") await chmod(lock, 0o644)
        if (fault === "symlink") {
          await rm(lock)
          await symlink(candidate, lock)
        }
        if (fault === "candidate-inode") {
          await rm(candidate)
          await writeFile(candidate, `${token} ${pid} ${uid}\n`, {
            mode: 0o600,
          })
        }
        const procUid = fault === "pid-uid" ? "999999" : uid
        await writeFile(
          join(procPid, "status"),
          `Name:\ttend-test\nUid:\t${procUid}\t${procUid}\t${procUid}\t${procUid}\n`,
        )
        const exactCmdline = [
          "sh",
          "-c",
          holderScript,
          "tend-lock-holder",
          root,
          lock,
          uid,
          token,
          "",
        ].join("\0")
        await writeFile(
          join(procPid, "cmdline"),
          fault === "cmdline" ? `${exactCmdline}wrong\0` : exactCmdline,
        )
        await writeFile(
          join(fakeBin, "stat"),
          `#!/bin/sh
format=$2
path=$3
if [ "\${TEND_TEST_WRONG_OWNER-0}" = 1 ] && [ "$format" = %u ] && [ "$path" = "$TEND_TEST_LOCK" ]; then
  printf '999999\\n'
  exit 0
fi
if [ "$(uname -s)" = Darwin ]; then
  case "$format" in
    %u) exec /usr/bin/stat -f %u "$path" ;;
    %a) exec /usr/bin/stat -f %Lp "$path" ;;
    %s) exec /usr/bin/stat -f %z "$path" ;;
  esac
fi
exec /usr/bin/stat -c "$format" "$path"
`,
          { mode: 0o700 },
        )
        await writeFile(
          signalCommand,
          `#!/bin/sh
printf '%s\\n' "$1" >> "$TEND_TEST_SIGNAL_LOG"
case "$TEND_TEST_SIGNAL_MODE:$1" in
  term-success:-TERM)
    rm -f -- "$TEND_TEST_LOCK" "$TEND_TEST_CANDIDATE" "$TEND_TEST_PROC/status" "$TEND_TEST_PROC/cmdline" ;;
  identity-changes-after-term:-TERM)
    printf 'changed\\0' > "$TEND_TEST_PROC/cmdline" ;;
  kill-success:-KILL)
    rm -f -- "$TEND_TEST_PROC/status" "$TEND_TEST_PROC/cmdline" ;;
esac
`,
          { mode: 0o700 },
        )
        const child = Bun.spawn(
          [
            "sh",
            "-c",
            stopScript,
            "tend-lock-stop",
            root,
            lock,
            uid,
            token,
            holderScript,
            procRoot,
            signalCommand,
          ],
          {
            env: {
              ...process.env,
              PATH: `${fakeBin}:/bin:/usr/bin`,
              TEND_TEST_CANDIDATE: candidate,
              TEND_TEST_LOCK: lock,
              TEND_TEST_PROC: procPid,
              TEND_TEST_SIGNAL_LOG: signalLog,
              TEND_TEST_SIGNAL_MODE: signalMode,
              TEND_TEST_WRONG_OWNER: fault === "owner-uid" ? "1" : "0",
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        )
        const [exitCode, stdout, stderr] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ])
        return {
          exitCode,
          stdout,
          stderr,
          signals: (await Bun.file(signalLog).exists())
            ? await Bun.file(signalLog).text()
            : "",
          lockExists: await Bun.file(lock).exists(),
        }
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }

    for (const fault of [
      "token",
      "owner-uid",
      "recorded-uid",
      "mode",
      "symlink",
      "candidate-inode",
      "pid-uid",
      "cmdline",
    ] as const) {
      const observed = await runStop(fault, "survive")
      expect({ fault, ...observed }).toMatchObject({
        fault,
        signals: "",
        lockExists: true,
      })
      expect(observed.exitCode).not.toBe(0)
    }
    expect(await runStop("none", "term-success")).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n",
      lockExists: false,
    })
    expect(
      await runStop("none", "identity-changes-after-term"),
    ).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n",
      lockExists: true,
    })
    expect(await runStop("none", "kill-success")).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n-KILL\n",
      lockExists: true,
    })
    expect(await runStop("none", "survive")).toMatchObject({
      exitCode: 1,
      signals: "-TERM\n-KILL\n",
      lockExists: true,
    })
  }, 15_000)

  test("a successor that wins between mine inspection and exact stop is accepted without unlink or failure", async () => {
    const successor = "fedcba9876543210fedcba9876543210"
    const fixture = retainedRemoteHolderFixture((_argv, sharedLock) => {
      sharedLock.token = successor
      return answer(1)
    })

    await expect(provisionerFor(fixture.fake.connection).ensure()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fixture.sharedLock.token).toBe(successor)
    expect(
      fixture.fake.calls.filter((argv) => argv[3] === "tend-lock-stop"),
    ).toHaveLength(1)
    expect(
      fixture.fake.calls.filter((argv) => argv[3] === "tend-lock-recover"),
    ).toEqual([])
    expect(fixture.forwards()).toBe(1)
  })

  test("a TERM-completed holder whose exact names remain is recovered as stale before forwarding", async () => {
    const fixture = retainedRemoteHolderFixture(() => answer(0))
    let stale = false
    const runRemote = fixture.fake.connection.runRemote.bind(
      fixture.fake.connection,
    )
    fixture.fake.connection.runRemote = async (argv, options) => {
      if (argv[3] === "tend-lock-stop") {
        fixture.fake.calls.push([...argv])
        stale = true
        return answer(0)
      }
      if (stale && argv[3] === "tend-lock-inspect") {
        fixture.fake.calls.push([...argv])
        return answer(0, "stale\n")
      }
      if (stale && argv[3] === "tend-lock-recover") {
        fixture.fake.calls.push([...argv])
        stale = false
        fixture.sharedLock.token = undefined
        return answer(0)
      }
      return runRemote(argv, options)
    }

    await expect(provisionerFor(fixture.fake.connection).ensure()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(stale).toBe(false)
    expect(
      fixture.fake.calls.filter((argv) => argv[3] === "tend-lock-recover"),
    ).toHaveLength(1)
    expect(fixture.forwards()).toBe(1)
  })

  test("a still-exact holder after bounded remote KILL rejects without forwarding", async () => {
    const fixture = retainedRemoteHolderFixture(() => answer(1))

    await expect(provisionerFor(fixture.fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(fixture.sharedLock.token).toBeDefined()
    expect(fixture.forwards()).toBe(0)
  })

  test("remote exact cleanup is attempted after local retirement fails, while the custody failure still blocks forwarding", async () => {
    const fixture = retainedRemoteHolderFixture((_argv, sharedLock) => {
      sharedLock.token = undefined
      return answer(0)
    })
    fixture.fake.connection.spawnRemote = async (argv) => {
      fixture.fake.calls.push([...argv])
      fixture.sharedLock.token = argv[7]
      return { exited: new Promise(() => {}), kill: () => {} }
    }

    await expect(provisionerFor(fixture.fake.connection).ensure()).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(
      fixture.fake.calls.filter((argv) => argv[3] === "tend-lock-stop"),
    ).toHaveLength(1)
    expect(fixture.sharedLock.token).toBeUndefined()
    expect(fixture.forwards()).toBe(0)
  })

  test("a lock-stop transport failure remains the release error even when final inspection is safe", async () => {
    const transportFailure = new Error("lock stop transport failed")
    const fixture = retainedRemoteHolderFixture((_argv, sharedLock) => {
      sharedLock.token = undefined
      throw transportFailure
    })

    await expect(provisionerFor(fixture.fake.connection).ensure()).rejects.toBe(
      transportFailure,
    )
    expect(fixture.forwards()).toBe(0)
  })

  test("a primary transaction failure stays first when exact remote stop also loses transport", async () => {
    const primary = new Error("primary transaction failed")
    const cleanup = new Error("lock stop transport failed")
    const fixture = retainedRemoteHolderFixture((_argv, sharedLock) => {
      sharedLock.token = undefined
      throw cleanup
    })
    const runRemote = fixture.fake.connection.runRemote.bind(
      fixture.fake.connection,
    )
    fixture.fake.connection.runRemote = async (argv, options) => {
      if (argv[3] === "tend-recover") throw primary
      return runRemote(argv, options)
    }

    let observed: unknown
    try {
      await provisionerFor(fixture.fake.connection).ensure()
    } catch (error) {
      observed = error
    }
    expect(observed).toBeInstanceOf(AggregateError)
    expect((observed as AggregateError).message).toBe(primary.message)
    expect((observed as AggregateError).errors).toEqual([primary, cleanup])
    expect(fixture.forwards()).toBe(0)
  })

  test("release fails closed when ownership cannot be proved", async () => {
    let started = false
    let releasing = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.7",
                status: "ready",
              }),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })
    const runRemote = fake.connection.runRemote.bind(fake.connection)
    fake.connection.runRemote = async (argv, options) => {
      if (releasing && argv[3] === "tend-lock-inspect") {
        fake.calls.push([...argv])
        return answer(0, "busy\ntrailing\n")
      }
      return runRemote(argv, options)
    }
    const spawnRemote = fake.connection.spawnRemote.bind(fake.connection)
    fake.connection.spawnRemote = async (argv) => {
      const holder = await spawnRemote(argv)
      return {
        exited: holder.exited,
        kill: (signal) => {
          releasing = true
          holder.kill(signal)
        },
      }
    }

    await expect(provisionerFor(fake.connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(
      fake.calls.some(
        (argv) => argv[3] === "tend-lock-inspect" && releasing,
      ),
    ).toBe(true)
  })

  for (const recoveredState of ["invalid", "missing"] as const) {
    test(`a matching daemon is safely restarted when its durable active pair is ${recoveredState}`, async () => {
      let running = true
      let recoveries = 0
      const fake = connectionWith((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
        if (argv[3] === "tend-recover") {
          recoveries += 1
          return answer(
            0,
            recoveries === 1 ? `${recoveredState}\n` : "missing\n",
          )
        }
        if (argv[0] === "curl") {
          return running
            ? answer(
                0,
                JSON.stringify({
                  protocolVersion: 1,
                  daemonInstanceId: "remote",
                  buildId: "0.1.7",
                  status: "ready",
                }),
              )
            : answer(7)
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-retire-recovery") {
          running = false
          return answer(0)
        }
        if (argv[3] === "tend-artifact-state") return answer(2)
        if (argv[3] === "tend-start") running = true
        return answer(0)
      })

      await provisionerFor(fake.connection).ensure()

      const labels = fake.calls.map((argv) =>
        argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
      )
      const recover = labels.indexOf("tend-recover")
      const retire = labels.indexOf("tend-retire-recovery")
      const discard = labels.indexOf("tend-discard-invalid-active")
      const activate = labels.indexOf("tend-active-prepare")
      const start = labels.indexOf("tend-start")
      expect(retire).toBeGreaterThan(recover)
      expect(activate).toBeGreaterThan(retire)
      expect(start).toBeGreaterThan(activate)
      expect(fake.calls[retire]?.[2]).toContain(
        'cmp -s - "/proc/$pid/cmdline"',
      )
      expect(fake.calls[retire]?.[2]).toContain('$runtime (deleted)')
      expect(fake.calls[retire]?.[2]).toContain(`kill -KILL "$pid"
  attempt=0
  while process_is_exact && [ "$attempt" -lt 10 ]`)
      expect(fake.calls[retire]?.[2]).toContain(
        `if process_is_exact; then exit 1; fi`,
      )
      if (recoveredState === "invalid") {
        expect(discard).toBeGreaterThan(retire)
        expect(activate).toBeGreaterThan(discard)
        expect(recoveries).toBe(2)
      } else {
        expect(discard).toBe(-1)
        expect(recoveries).toBe(1)
      }
      expect(fake.activeLock()).toBeUndefined()
    })
  }

  test("an unreadable local artifact cannot mutate or retire a damaged target", async () => {
    let recoveries = 0
    const events: string[] = []
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") {
        return answer(0, "Linux\n")
      }
      if (argv[0] === "uname" && argv[1] === "-m") {
        return answer(0, "x86_64\n")
      }
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-recovery-mutation-check") {
        events.push("damaged-target-probed")
        return answer(2)
      }
      if (argv[3] === "tend-recover") {
        recoveries += 1
        return answer(0, recoveries === 1 ? "invalid\n" : "missing\n")
      }
      if (argv[0] === "curl") {
        return answer(
          0,
          JSON.stringify({
            protocolVersion: 1,
            daemonInstanceId: "remote",
            buildId: "0.1.7",
            status: "ready",
          }),
        )
      }
      return answer(0)
    })
    let bundleRead = false
    const provisioner = createRemoteDaemonProvisioner({
      connection: fake.connection,
      buildId: "0.1.7",
      bunVersion: "1.3.5",
      localSocketPath: "/tmp/tend-ssh-501/remote.sock",
      readRuntimeArchive: async () => {
        events.push("runtime-read")
        throw new Error("carried runtime is unreadable")
      },
      readDaemonBundle: async () => {
        events.push("bundle-read")
        bundleRead = true
        return new TextEncoder().encode("daemon")
      },
      sleep: async () => {},
    })

    await expect(provisioner.ensure()).rejects.toThrow(
      "carried runtime is unreadable",
    )

    const labels = fake.calls.map((argv) =>
      argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
    )
    expect(bundleRead).toBe(true)
    expect(events).toEqual([
      "damaged-target-probed",
      "runtime-read",
      "bundle-read",
    ])
    expect(labels).toContain("tend-lock-holder")
    const recoveryCheck = fake.calls.find(
      (argv) => argv[3] === "tend-recovery-mutation-check",
    )
    expect(recoveryCheck?.[2]).toContain("active.incoming-*")
    expect(recoveryCheck?.[2]).toContain("active.previous-*")
    expect(recoveryCheck?.[2]).toContain("manifest.incoming")
    expect(recoveryCheck?.[2]).toContain("provision.owner-*")
    expect(
      labels.filter(
        (label) =>
          label === "tend-recover" ||
          label === "tend-prepare" ||
          label === "tend-socket-recover" ||
          label === "tend-retire-recovery" ||
          label === "tend-discard-invalid-active" ||
          label === "tend-retire" ||
          label.startsWith("tend-active-") ||
          label === "tend-start",
      ),
    ).toEqual([])
    expect(fake.activeLock()).toBeUndefined()
  })

  test("two independent provisioners serialize different builds and the waiter re-probes", async () => {
    const sharedLock: { token?: string } = {}
    let activeBuild: string | undefined
    let stagedBuild: string | undefined
    let firstMutationEntered!: () => void
    const firstMutation = new Promise<void>((resolve) => {
      firstMutationEntered = resolve
    })
    let releaseFirstMutation!: () => void
    const firstMutationReleased = new Promise<void>((resolve) => {
      releaseFirstMutation = resolve
    })
    let heldFirstMutation = false
    const starts: string[] = []

    const remote = async (argv: readonly string[]): Promise<SshCommandResult> => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") {
        return answer(0, activeBuild === undefined ? "missing\n" : "valid\n")
      }
      if (argv[0] === "curl") {
        return activeBuild === undefined
          ? answer(7)
          : answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: activeBuild,
                status: "ready",
              }),
            )
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") {
        expect(sharedLock.token).toBeDefined()
        if (!heldFirstMutation) {
          heldFirstMutation = true
          firstMutationEntered()
          await firstMutationReleased
        }
        return answer(2)
      }
      if (argv[3] === "tend-active-prepare") {
        expect(sharedLock.token).toBeDefined()
        stagedBuild = /\/daemon-([^/]+)-[0-9a-f]{64}\/daemon\.mjs$/.exec(
          argv[5] ?? "",
        )?.[1]
        return answer(0)
      }
      if (argv[3] === "tend-start") {
        expect(sharedLock.token).toBeDefined()
        activeBuild = stagedBuild
        starts.push(activeBuild!)
        return answer(0)
      }
      if (
        argv[3]?.startsWith("tend-") ||
        (argv[0] === "sh" && argv[1] === "-c")
      ) {
        expect(sharedLock.token).toBeDefined()
        return answer(0)
      }
      throw new Error(`unexpected remote command: ${argv.join(" ")}`)
    }
    const first = connectionWith(remote, sharedLock)
    const second = connectionWith(remote, sharedLock)
    const make = (connection: SshConnection, buildId: string) =>
      createRemoteDaemonProvisioner({
        connection,
        buildId,
        bunVersion: "1.3.5",
        localSocketPath: `/tmp/${buildId}.sock`,
        readRuntimeArchive: async () => Bun.gzipSync(new Uint8Array([1])),
        readDaemonBundle: async () => new TextEncoder().encode(buildId),
        sleep: async () => Bun.sleep(1),
      })

    const firstEnsure = make(first.connection, "0.1.7-a").ensure()
    await firstMutation
    const secondEnsure = make(second.connection, "0.1.7-b").ensure()
    await Promise.resolve()
    releaseFirstMutation()
    await Promise.all([firstEnsure, secondEnsure])

    expect(starts).toEqual(["0.1.7-a", "0.1.7-b"])
    const secondLabels = second.calls.map((argv) =>
      argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
    )
    expect(
      secondLabels.filter((label) => label === "tend-lock-holder").length,
    ).toBeGreaterThan(1)
    const acquired = secondLabels.lastIndexOf("tend-lock-holder")
    expect(
      secondLabels.slice(acquired + 1).filter((label) => label === "curl"),
    ).not.toHaveLength(0)
  })

  test("holder exit aborts the transaction before any later remote mutation", async () => {
    let lockToken: string | undefined
    let lockStale = false
    let finishHolder!: (code: number) => void
    let holderExited = false
    let forwarded = false
    const labelsAfterLoss: string[] = []
    const calls: string[][] = []
    const connection: SshConnection = {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv) => {
        calls.push([...argv])
        const label = argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!
        if (
          holderExited &&
          label !== "tend-lock-inspect" &&
          label !== "tend-lock-recover"
        ) {
          labelsAfterLoss.push(label)
        }
        if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
        if (label === "tend-preflight" || label === "tend-prepare") {
          return answer(0)
        }
        if (label === "tend-lock-inspect") {
          return answer(
            0,
            lockStale
              ? "stale\n"
              : lockToken === undefined
              ? "missing\n"
              : lockToken === argv[7]
                ? "mine\n"
                : "busy\n",
          )
        }
        if (label === "tend-lock-recover" && lockStale) {
          lockStale = false
          lockToken = undefined
          return answer(0)
        }
        if (label === "tend-recover") return answer(0, "missing\n")
        if (label === "curl") return answer(7)
        if (label === "test") return answer(1)
        if (label === "tend-artifact-state") {
          holderExited = true
          lockStale = true
          finishHolder(70)
          return answer(2)
        }
        return answer(0)
      },
      spawnRemote: async (argv) => {
        lockToken = argv[7]!
        const exited = new Promise<number>((resolve) => {
          finishHolder = resolve
        })
        return {
          exited,
          kill: () => {
            lockToken = undefined
            finishHolder(0)
          },
        }
      },
      forward: async () => {
        forwarded = true
      },
      wrapAttach: (command) => command,
    }

    await expect(provisionerFor(connection).ensure()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(
      calls.filter((argv) => argv[3] === "tend-artifact-state"),
    ).toHaveLength(1)
    expect(
      calls.filter((argv) => argv[3] === "tend-lock-recover"),
    ).toHaveLength(1)
    expect(lockStale).toBe(false)
    expect(labelsAfterLoss).toEqual([])
    expect(forwarded).toBe(false)
  })

  test("crash recovery validates exact generations before mutation and GC never unlinks the active pair", async () => {
    let started = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (
        argv[3] === "tend-preflight" ||
        argv[3] === "tend-prepare" ||
        argv[3] === "tend-lock-acquire" ||
        argv[3] === "tend-lock-release" ||
        argv[3] === "tend-gc"
      ) {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.7",
                status: "ready",
              }),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })

    await provisionerFor(fake.connection).ensure()

    const recover = fake.calls.find((argv) => argv[3] === "tend-recover")
    const artifact = fake.calls.findIndex(
      (argv) => argv[3] === "tend-artifact-state",
    )
    expect(recover).toBeDefined()
    expect(fake.calls.indexOf(recover!)).toBeLessThan(artifact)
    expect(recover?.[2]).toContain("active.incoming-")
    expect(recover?.[2]).toContain("active.previous-")
    expect(recover?.[2]).toContain(
      "active.incoming-*|active.previous-*)",
    )
    expect(recover?.[2]).toContain(
      "grep -q '^active\\.\\(incoming\\|previous\\)-[0-9a-f]\\{16\\}$'",
    )
    expect(recover?.[2]).not.toContain(
      `-maxdepth 1 -type d \\( -name 'active.incoming-*'`,
    )
    expect(recover?.[2]).not.toContain(
      `-maxdepth 1 -type d -printf '%f\\n'`,
    )
    expect(recover?.[2]).not.toContain(
      `-maxdepth 1 -type f -name 'provision.owner-*'`,
    )
    expect(recover?.[2]).toContain("sha256sum")
    expect(recover?.[2]).toContain("manifest")
    expect(recover?.[2]).toContain(
      `[ "$(stat -c %s "$manifest")" = 145 ]`,
    )
    expect(recover?.[2]).toContain("bun-[0-9A-Za-z._+-]")
    expect(recover?.[2]).toContain("daemon-[0-9A-Za-z._+-]")
    expect(recover?.[2]).toContain("bun-*|daemon-*)")
    expect(recover?.[2]).toContain("provision.owner-")
    expect(recover?.[2]).toContain("provision.owner-*)")
    expect(recover?.[2]).toContain(
      "grep -q '^provision\\.owner-[0-9a-f]\\{32\\}$'",
    )
    const inspectLock = fake.calls.find(
      (argv) => argv[3] === "tend-lock-inspect",
    )
    expect(inspectLock?.[2]).toContain(
      `[ "$(stat -c %s "$lock")" -le 128 ]`,
    )
    const manifestWrite = fake.calls.find(
      (argv) => argv[3] === "tend-active-manifest-write",
    )
    const manifestPublish = fake.calls.find(
      (argv) => argv[3] === "tend-active-manifest-publish",
    )
    expect(manifestWrite?.[2]).toContain("manifest.incoming")
    expect(manifestWrite?.[2]).toContain("sync -f")
    expect(manifestPublish?.[2]).toContain("mv -T")
    const gc = fake.calls.find((argv) => argv[3] === "tend-gc")
    expect(gc).toBeDefined()
    expect(gc?.[2]).toContain("-ef")
    expect(gc?.[2]).toContain("NR > 2")
    expect(gc?.[2]).toContain('case "$base" in')
    expect(gc?.[2]).toContain("bun-*)")
    expect(gc?.[2]).toContain("daemon-*)")
    expect(gc?.[2]).toContain(
      "grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$'",
    )
    expect(gc?.[2]).not.toContain("|| continue ;;")
    expect(gc?.[2]).toContain('[ "$(stat -c %a "$dir")" = 700 ]')
    expect(gc?.[2]).toContain(
      '[ "$(stat -c %s "$file")" -le "$maximum" ]',
    )
    expect(gc?.[2]).toContain(
      `[ -e "$dir" ] || [ -L "$dir" ] || continue`,
    )

    const cleanPrevious = fake.calls.find(
      (argv) => argv[3] === "tend-active-clean-previous",
    )
    expect(cleanPrevious).toBeDefined()
    expect(cleanPrevious?.[2]).toMatch(
      /rmdir -- "\$previous"\s+sync -f "\$\(dirname "\$previous"\)"/,
    )
  })
})
