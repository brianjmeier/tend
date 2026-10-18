import { testClock } from "../../../../packages/protocol/src/test-clock"
import { sequentialIds } from "./test-support/sequential-ids"
import { beforeEach, afterEach, describe, expect, test } from "bun:test"
import {
  createDaemonRuntime,
  type DaemonRuntime,
  type DaemonScope,
} from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
let provisionerScope: DaemonScope
beforeEach(() => {
  runtime = createDaemonRuntime()
  provisionerScope = runtime.scope("services")
})
afterEach(() => runtime.dispose())
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rm,
  stat,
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
import {
  artifactManifestBytes,
  deriveArtifactGeneration,
  describeLinuxArtifact,
} from "./artifact-generation"


import { MachineUnavailable } from "./machine-failures"
const answer = (exitCode: number, stdout = ""): SshCommandResult => ({
  exitCode,
  stdout,
  stderr: "",
})
const passwdRecord =
  "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n"

const transactionCommandArgv = (argv: readonly string[]): readonly string[] =>
  argv[3] === "tend-transaction-command" ? argv.slice(10) : argv

const exactTransactionGateAssertion = `[ "$gate" = "$root/provision.gate" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]`

const expectExactTransactionGate = (script: string | undefined): void => {
  expect(script).toContain(exactTransactionGateAssertion)
}

const canonicalTransactionPidAssertion =
  "grep -Eq '^[1-9][0-9]{0,9}$'"

const testArtifacts = (daemon = "daemon") => {
  const runtime = new Uint8Array([1])
  const runtimeArchive = Bun.gzipSync(runtime)
  const daemonBundle = new TextEncoder().encode(daemon)
  return {
    runtime,
    runtimeArchive,
    daemonBundle,
    descriptor: describeLinuxArtifact({
      runtime,
      runtimeArchive,
      daemonBundle,
    }),
  }
}

const artifactHealth = (
  buildId = "0.1.8",
  artifacts = testArtifacts(),
) =>
  `${JSON.stringify({
    protocolVersion: 1,
    daemonInstanceId: "remote",
    buildId,
    artifactGeneration: deriveArtifactGeneration(
      artifacts.descriptor.runtime.sha256,
      artifacts.descriptor.daemonBundle.sha256,
    ),
    status: "ready",
  })}\n200\n`

const connectionWith = (
  run: (
    argv: readonly string[],
    stdin?: Uint8Array | string,
    signal?: AbortSignal,
  ) => SshCommandResult | Promise<SshCommandResult>,
  sharedLock: { token?: string } = {},
  loginEnvironment: SshCommandResult = answer(
    0,
    "tend-user-environment-ready\n",
  ),
  gateInspection: SshCommandResult = answer(0),
  recoveryInspection: SshCommandResult = answer(0, "no-previous\n"),
): {
  connection: SshConnection
  calls: string[][]
  rawCalls: string[][]
  activeLock: () => string | undefined
} => {
  const calls: string[][] = []
  const rawCalls: string[][] = []
  return {
    calls,
    rawCalls,
    activeLock: () => sharedLock.token,
    connection: {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv, options) => {
        rawCalls.push([...argv])
        const command = transactionCommandArgv(argv)
        calls.push([...command])
        if (command.includes("tend-user-environment-probe")) {
          return loginEnvironment
        }
        if (command.includes("tend-user-home-probe")) {
          return answer(0, passwdRecord)
        }
        if (command[3] === "tend-remote-state-authority") {
          return answer(0, "legacy-v1\n")
        }
        if (command[3] === "tend-root-inspect") return answer(0)
        if (command[3] === "tend-gate-inspect") return gateInspection
        if (command[3] === "tend-lock-inspect") {
          return answer(
            0,
            sharedLock.token === undefined
              ? "missing\n"
              : sharedLock.token === command[7]
                ? "mine\n"
                : "busy\n",
          )
        }
        if (command[3] === "tend-lock-holder-inspect") {
          return answer(
            0,
            sharedLock.token === command[7] ? "present\n" : "missing\n",
          )
        }
        if (command[3] === "tend-recovery-previous-inspect") {
          return recoveryInspection
        }
        const response = await run(command, options?.stdin, options?.signal)
        return command[3] === "tend-start" &&
          response.exitCode === 0 &&
          response.stdout === ""
          ? { ...response, stdout: "4242\n" }
          : response
      },
      spawnRemote: async (argv) => {
        rawCalls.push([...argv])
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
          releaseStdin: () => {
            if (sharedLock.token === token) sharedLock.token = undefined
            if (owns) finishLock(0)
          },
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

const fakeClock = (
  sleep: (milliseconds: number) => Promise<void> = async () => {},
) => {
  const clock = testClock({ startsAt: 0 })
  return {
    sleep: async (milliseconds: number) => {
      await sleep(milliseconds)
      await clock.advance(milliseconds)
    },
    now: clock.now,
    timers: clock.timers,
  }
}

const silentLog = { info: () => {}, warn: () => {}, error: () => {} }

const provisionerFor = (
  connection: SshConnection,
  sleep: (milliseconds: number) => Promise<void> = async () => {},
  openUpdateHold?: Parameters<typeof createRemoteDaemonProvisioner>[0]["openUpdateHold"],
) => {
  const artifacts = testArtifacts()
  return createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
    scope: provisionerScope,
    connection,
    buildId: "0.1.8",
    cutoverFloor: "0.1.0",
    bunVersion: "1.3.5",
    localSocketPath: "/tmp/tend-ssh-501/remote.sock",
    readArtifactDescriptor: async () => artifacts.descriptor,
    readRuntimeArchive: async () => artifacts.runtimeArchive,
    readDaemonBundle: async () => artifacts.daemonBundle,
    ...(openUpdateHold === undefined ? {} : { openUpdateHold }),
    ...fakeClock(sleep),
    log: silentLog,
  })
}

const captureProvisionScripts = async (
  gateInspection: SshCommandResult = answer(0),
) => {
  let started = false
  const fake = connectionWith(
    (argv) => {
      if (argv[0] === "uname" && argv[1] === "-s")
        return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m")
        return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-gate-prepare") return answer(0)
      if (argv[3] === "tend-recovery-mutation-check") return answer(0)
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") {
        return started ? answer(0, artifactHealth()) : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    },
    {},
    answer(0, "tend-user-environment-ready\n"),
    gateInspection,
  )
  await provisionerFor(fake.connection).deploy()
  return fake
}

const flockWaitingUnder = async (parent: { pid: number; exitCode: number | null }): Promise<boolean> => {
  for (;;) {
    if (parent.exitCode !== null) return false
    for (const entry of await readdir("/proc")) {
      if (!/^\d+$/.test(entry)) continue
      const line = await readFile(`/proc/${entry}/stat`, "utf8").catch(() => "")
      const fields = /^\d+ \((.*)\) \S+ (\d+)/.exec(line)
      if (fields?.[1] === "flock" && Number(fields[2]) === parent.pid) return true
    }
    await Bun.sleep(5)
  }
}

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}.`)
}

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
    if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
    if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
    if (argv[3] === "tend-recover") return answer(0, "valid\n")
    if (argv[0] === "curl") {
      return answer(
        0,
        artifactHealth(),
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
      releaseStdin: () => finishLocal(0),
      kill: () => finishLocal(0),
    }
  }
  fake.connection.forward = async () => {
    forwards += 1
  }
  return { fake, sharedLock, forwards: () => forwards }
}

const heldMutationDuringStop = (onAbort: () => void = () => {}) => {
  let releaseHasStarted = false
  let mutationEntered!: () => void
  const mutationStarted = new Promise<void>((resolve) => {
    mutationEntered = resolve
  })
  let releaseEntered!: () => void
  const releaseStarted = new Promise<void>((resolve) => {
    releaseEntered = resolve
  })
  let finishRelease!: (answer: SshCommandResult) => void
  let failRelease!: (error: unknown) => void
  const release = new Promise<SshCommandResult>((resolve, reject) => {
    finishRelease = resolve
    failRelease = reject
  })
  let mutationFinished = false
  let rejectMutation: ((error: unknown) => void) | undefined
  let releaseSignal: AbortSignal | undefined
  let forwards = 0
  const fake = connectionWith((argv) => {
    if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
    if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
    if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
    if (
      argv[3] === "tend-preflight" ||
      argv[3] === "tend-recovery-mutation-check"
    ) {
      return answer(0)
    }
    throw new Error(`unexpected command: ${argv.join(" ")}`)
  })
  const runRemote = fake.connection.runRemote
  fake.connection.runRemote = (argv, options) => {
    const command = transactionCommandArgv(argv)
    if (argv[3] === "tend-transaction-command" && command[3] === "tend-recover") {
      mutationEntered()
      return new Promise<SshCommandResult>((_resolve, reject) => {
        rejectMutation = reject
        options?.signal?.addEventListener(
          "abort",
          () => {
            mutationFinished = true
            onAbort()
            reject(options.signal?.reason)
          },
          { once: true },
        )
      })
    }
    if (mutationFinished && argv[3] === "tend-lock-inspect") {
      releaseSignal = options?.signal
      releaseHasStarted = true
      releaseEntered()
      return release
    }
    return runRemote(argv, options)
  }
  fake.connection.forward = async () => {
    forwards += 1
  }
  return {
    provisioner: provisionerFor(fake.connection),
    mutationStarted,
    releaseStarted,
    finishRelease,
    failRelease,
    failMutation: (error: unknown) => {
      mutationFinished = true
      rejectMutation?.(error)
    },
    releaseSignal: () => releaseSignal,
    releaseHasStarted: () => releaseHasStarted,
    forwards: () => forwards,
  }
}

describe("remote provision transaction invariants", () => {
  test.each([false, true])("immediate root disposal joins the registered deployment with first-call reentry=%s", async (reenter) => {
    let ensured = 0
    const fake = connectionWith(() => { throw new Error("SSH work started after shutdown") })
    fake.connection.ensureMaster = async () => {
      ensured += 1
      if (reenter) void runtime.dispose()
    }
    const provisioner = provisionerFor(fake.connection)
    const first = provisioner.deploy()
    if (!reenter) expect(provisioner.deploy()).toBe(first)
    const failure = first.catch(error => error)
    await runtime.dispose()
    expect(await failure).toBeInstanceOf(Error)
    expect(ensured).toBe(1)
    await expect(provisioner.deploy()).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
    await provisioner.stop()
  })

  test("root closes a provisioner even without an explicit stop finalizer", async () => {
    const fixture = heldMutationDuringStop()
    const deploying = fixture.provisioner.deploy().catch(error => error)
    await fixture.mutationStarted
    let disposed = false
    const stopping = runtime.dispose().then(() => { disposed = true })
    try {
      await Bun.sleep(0)
      expect(fixture.releaseHasStarted()).toBe(true)
      expect(disposed).toBe(false)
    } finally {
      fixture.finishRelease(answer(0, "missing\n"))
      await fixture.provisioner.stop()
      await deploying
      await stopping
    }
  })

  test("stop is memoized before abort listeners can reenter it", async () => {
    let reentered: Promise<void> | undefined
    const fixture = heldMutationDuringStop(() => { reentered = fixture.provisioner.stop() })
    const deploying = fixture.provisioner.deploy().catch(error => error)
    await fixture.mutationStarted
    const stopping = fixture.provisioner.stop()
    try {
      expect(reentered).toBe(stopping)
    } finally {
      fixture.finishRelease(answer(0, "missing\n"))
      await stopping
      await deploying
    }
  })

  test("stop aborts an admitted mutation but drains exact holder release before settling", async () => {
    const fixture = heldMutationDuringStop()
    const deploying = fixture.provisioner.deploy()
    await fixture.mutationStarted

    const stopping = fixture.provisioner.stop()
    await fixture.releaseStarted
    expect(fixture.releaseSignal()).toBeUndefined()
    let stopSettled = false
    void stopping.then(
      () => {
        stopSettled = true
      },
      () => {
        stopSettled = true
      },
    )
    await Promise.resolve()
    expect(stopSettled).toBe(false)

    fixture.finishRelease(answer(0, "missing\n"))
    await expect(deploying).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await expect(stopping).resolves.toBeUndefined()
    expect(fixture.forwards()).toBe(0)
  })

  test("an exact holder release failure remains visible through stop", async () => {
    const fixture = heldMutationDuringStop()
    const releaseFailure = new Error("exact holder release failed")
    const deploying = fixture.provisioner.deploy()
    await fixture.mutationStarted

    const stopping = fixture.provisioner.stop()
    await fixture.releaseStarted
    const deploymentFailure = deploying.catch((error: unknown) => error)
    const stopFailure = stopping.catch((error: unknown) => error)
    fixture.failRelease(releaseFailure)

    expect(await deploymentFailure).toBe(releaseFailure)
    expect(await stopFailure).toBe(releaseFailure)
    expect(fixture.forwards()).toBe(0)
  })

  test("a primary command failure settled before stop remains visible after exact release", async () => {
    const fixture = heldMutationDuringStop()
    const primaryFailure = new Error("primary remote mutation failed")
    const deploying = fixture.provisioner
      .deploy()
      .catch((error: unknown) => error)
    await fixture.mutationStarted

    fixture.failMutation(primaryFailure)
    const stopping = fixture.provisioner.stop().catch((error: unknown) => error)
    await fixture.releaseStarted
    fixture.finishRelease(answer(0, "missing\n"))

    expect(await deploying).toBe(primaryFailure)
    expect(await stopping).toBe(primaryFailure)
    expect(fixture.forwards()).toBe(0)
  })

  test("stop cancellation does not wrap a sole acquisition-release failure", async () => {
    const releaseFailure = new Error("acquisition holder release failed")
    let inspectionEntered!: () => void
    const inspectionStarted = new Promise<void>((resolve) => {
      inspectionEntered = resolve
    })
    let acquisitionCancelled = false
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight") return answer(0)
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const runRemote = fake.connection.runRemote
    fake.connection.runRemote = async (argv, options) => {
      if (argv[3] === "tend-lock-inspect") {
        if (acquisitionCancelled) throw releaseFailure
        inspectionEntered()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              acquisitionCancelled = true
              reject(options.signal?.reason)
            },
            { once: true },
          )
        })
      }
      return runRemote(argv, options)
    }
    const provisioner = provisionerFor(fake.connection)
    const deploying = provisioner.deploy().catch((error: unknown) => error)
    await inspectionStarted

    const stopping = provisioner.stop().catch((error: unknown) => error)

    expect(await deploying).toBe(releaseFailure)
    expect(await stopping).toBe(releaseFailure)
  })

  test("stop during busy-holder release cannot spawn a retry holder", async () => {
    const sharedLock = { token: "f".repeat(32) }
    let graceEntered!: () => void
    const graceStarted = new Promise<void>((resolve) => {
      graceEntered = resolve
    })
    let releaseGrace!: () => void
    const graceReleased = new Promise<void>((resolve) => {
      releaseGrace = resolve
    })
    let sleepCalls = 0
    const fake = connectionWith(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-preflight") return answer(0)
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      sharedLock,
    )
    let holderSpawns = 0
    const spawnRemote = fake.connection.spawnRemote
    fake.connection.spawnRemote = (argv) => {
      holderSpawns += 1
      return spawnRemote(argv)
    }
    const provisioner = provisionerFor(fake.connection, async () => {
      sleepCalls += 1
      if (sleepCalls === 1) {
        graceEntered()
        await graceReleased
      }
    })
    const deploying = provisioner.deploy().catch((error: unknown) => error)
    await graceStarted

    const stopping = provisioner.stop()
    releaseGrace()

    expect(await deploying).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
    await expect(stopping).resolves.toBeUndefined()
    expect(holderSpawns).toBe(1)
  })

  test("the exact baseline-glibc runtime contract is proved before remote state is mutated", async () => {
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-preflight") return answer(1)
      throw new Error(`mutation reached: ${argv.join(" ")}`)
    })

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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
    expect(preflight?.[2]).toContain("loader=/lib64/ld-linux-x86-64.so.2")
    expect(preflight?.[2]).toContain(
      `LC_ALL=C "$loader" --version | LC_ALL=C awk '${GLIBC_LOADER_VERSION_AWK}' >/dev/null`,
    )
    expect(preflight?.[2]).toContain("printf xy | head -c 1")
    expect(preflight?.[2]).toContain("command -v flock")
    expect(preflight?.[2]).toContain("flock -s")
    expect(preflight?.[2]).toContain("flock -n -x")
    expect(preflight?.[2]).toContain("flock -u")
    expect(preflight?.[2]).not.toMatch(/\b(?:avx|avx2|musl)\b/)
    expect(preflight?.[2]).not.toMatch(/\bdate\b/)
    expect(fake.calls.some((argv) => argv[3] === "tend-prepare")).toBe(false)
  })

  test.each([
    {
      name: "descriptor-understated expansion",
      expandedBytes: 8_194,
      describedBytes: 8_192,
      observedBytes: 8_193,
    },
    {
      name: "truncated expansion",
      expandedBytes: 8_191,
      describedBytes: 8_192,
      observedBytes: 8_191,
    },
  ])(
    "bounded remote runtime expansion rejects $name and cleans its stage",
    async ({ expandedBytes, describedBytes, observedBytes }) => {
      const root = await mkdtemp("/tmp/tend-expansion-proof-")
      const expandedRuntime = new Uint8Array(expandedBytes)
      const describedRuntime = new Uint8Array(describedBytes)
      const runtimeArchive = Bun.gzipSync(expandedRuntime)
      const daemonBundle = new TextEncoder().encode("daemon")
      const descriptor = describeLinuxArtifact({
        runtimeArchive,
        runtime: describedRuntime,
        daemonBundle,
      })
      let stage: string | undefined
      let expandedSize: number | undefined
      let cleaned = false
      const shell = (argv: readonly string[]): SshCommandResult => {
        const child = Bun.spawnSync([...argv], {
          stdout: "pipe",
          stderr: "pipe",
        })
        return {
          exitCode: child.exitCode,
          stdout: new TextDecoder().decode(child.stdout),
          stderr: new TextDecoder().decode(child.stderr),
        }
      }
      const fake = connectionWith(async (argv, stdin) => {
        if (argv[0] === "uname" && argv[1] === "-s")
          return answer(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return answer(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u")
          return answer(0, `${process.getuid?.() ?? 0}\n`)
        if (argv[3] === "tend-preflight") return answer(0)
        if (argv[3] === "tend-recovery-mutation-check") return answer(0)
        if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
        if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
        if (argv[3] === "tend-recover") return answer(0, "valid\n")
        if (argv[0] === "test") return answer(1)
        if (argv[0] === "curl") return answer(7)
        if (argv[3] === "tend-artifact-state") {
          return argv[5]?.endsWith("/runtime") ? answer(2) : answer(0)
        }
        if (argv[3] === "tend-prepare") {
          await mkdir(argv[4]!, { recursive: true, mode: 0o700 })
          await chmod(argv[4]!, 0o700)
          return answer(0)
        }
        if (argv[3] === "tend-stage-runtime") {
          stage = argv[4]!
          await mkdir(stage, { mode: 0o700 })
          return answer(0)
        }
        if (argv[3] === "tend-upload-runtime") {
          if (!(stdin instanceof Uint8Array)) throw new Error("missing archive")
          await writeFile(argv[4]!, stdin, { mode: 0o600 })
          return answer(0)
        }
        if (argv[3] === "tend-install-runtime") {
          expect(argv[2]).toContain(
            'gzip -cd -- "$2" | head -c "$(( $8 + 1 ))" > "$3"',
          )
          expect(argv[2]).toContain('[ "$(stat -c %s "$3")" = "$8" ]')
          expect(argv[2]).toContain('[ "$actual" = "$6" ]')
          const maximum = Number(argv[11]) + 1
          const bounded = Bun.gunzipSync(runtimeArchive).slice(0, maximum)
          await writeFile(argv[6]!, bounded, { mode: 0o700 })
          expandedSize = bounded.byteLength
          return answer(1)
        }
        if (argv[3] === "tend-clean-artifact") {
          const cleanup = shell(argv)
          cleaned = cleanup.exitCode === 0
          return cleanup
        }
        throw new Error(`unexpected remote command: ${argv.join(" ")}`)
      })
      const provisioner = createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
        scope: provisionerScope,
        connection: fake.connection,
        buildId: "0.1.8",
        cutoverFloor: "0.1.0",
        bunVersion: "1.3.5",
        localSocketPath: "/tmp/tend-expansion-proof.sock",
        remoteRoot: root,
        readArtifactDescriptor: async () => descriptor,
        readRuntimeArchive: async () => runtimeArchive,
        readDaemonBundle: async () => daemonBundle,
        ...fakeClock(),
        log: silentLog,
      })

      try {
        await expect(provisioner.deploy()).rejects.toThrow(
          'The machine "brian@dev.internal" is unreachable.',
        )
        expect(fake.calls.map((argv) => argv[3] ?? argv[0])).toContain(
          "tend-install-runtime",
        )
        expect(expandedSize).toBe(observedBytes)
        expect(cleaned).toBe(true)
        expect(stage).toBeDefined()
        await expect(stat(stage!)).rejects.toThrow()
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  test("a malformed login-environment probe is refused before remote state or artifacts are touched", async () => {
    let artifactRead = false
    const fake = connectionWith(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-preflight") return answer(0)
        throw new Error(`mutation reached: ${argv.join(" ")}`)
      },
      {},
      answer(0, "wrong-but-successful\n"),
    )
    const provisioner = createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
      scope: provisionerScope,
      connection: fake.connection,
      buildId: "0.1.8",
      cutoverFloor: "0.1.0",
      bunVersion: "1.3.5",
      localSocketPath: "/tmp/tend-ssh-501/remote.sock",
      readArtifactDescriptor: async () => {
        artifactRead = true
        return testArtifacts().descriptor
      },
      readRuntimeArchive: async () => {
        artifactRead = true
        return Bun.gzipSync(new Uint8Array([1]))
      },
      readDaemonBundle: async () => {
        artifactRead = true
        return new TextEncoder().encode("daemon")
      },
      ...fakeClock(),
      log: silentLog,
    })

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" does not support Tend\'s Linux/x64 runtime.',
    )
    expect(artifactRead).toBe(false)
    expect(fake.calls.some((argv) => argv[3] === "tend-root-inspect")).toBe(
      false,
    )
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
              artifactHealth(),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })

    await provisionerFor(fake.connection).deploy()

    const labels = fake.calls.map((argv) =>
      argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
    )
    const acquire = labels.indexOf("tend-lock-holder")
    const probes = labels
      .map((label, index) => (label === "curl" ? index : -1))
      .filter((index) => index >= 0)
    const artifact = labels.indexOf("tend-artifact-state")
    expect(acquire).toBeGreaterThan(0)
    expect(probes.some((index) => index > acquire && index < artifact)).toBe(
      true,
    )
    expect(labels.filter((label) => label === "tend-lock-holder")).toHaveLength(
      1,
    )
    expect(fake.activeLock()).toBeUndefined()
  })

  test("successful provisioning releases holder input without signaling its process", async () => {
    const sharedLock: { token?: string } = {}
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (
        argv[3] === "tend-preflight" ||
        argv[3] === "tend-recovery-mutation-check" ||
        argv[3] === "tend-gc"
      ) {
        return answer(0)
      }
      if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
      if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[0] === "curl") return answer(0, artifactHealth())
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    }, sharedLock)
    const holderEvents: string[] = []
    fake.connection.spawnRemote = async (argv) => {
      fake.rawCalls.push([...argv])
      fake.calls.push([...argv])
      const token = argv[7]!
      sharedLock.token = token
      let finish!: (exitCode: number) => void
      let finished = false
      const finishOnce = () => {
        if (finished) return
        finished = true
        sharedLock.token = undefined
        finish(0)
      }
      return {
        exited: new Promise<number>((resolve) => {
          finish = resolve
        }),
        releaseStdin: () => {
          holderEvents.push("release-stdin")
          finishOnce()
        },
        kill: (signal = "SIGTERM") => {
          holderEvents.push(signal)
          finishOnce()
        },
      }
    }

    await provisionerFor(fake.connection).deploy()

    expect(holderEvents).toEqual(["release-stdin"])
    expect(fake.activeLock()).toBeUndefined()
  })

  test("a holder that ignores EOF is released through the exact remote fallback and joined", async () => {
    const sharedLock: { token?: string } = {}
    const holderEvents: string[] = []
    let finishHolder!: (exitCode: number) => void
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (
        argv[3] === "tend-preflight" ||
        argv[3] === "tend-recovery-mutation-check" ||
        argv[3] === "tend-gc"
      ) {
        return answer(0)
      }
      if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
      if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[0] === "curl") return answer(0, artifactHealth())
      if (argv[3] === "tend-lock-stop") {
        holderEvents.push("exact-stop")
        sharedLock.token = undefined
        finishHolder(0)
        return answer(0)
      }
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    }, sharedLock)
    fake.connection.spawnRemote = async (argv) => {
      fake.rawCalls.push([...argv])
      fake.calls.push([...argv])
      sharedLock.token = argv[7]
      return {
        exited: new Promise<number>((resolve) => {
          finishHolder = resolve
        }).then((exitCode) => {
          holderEvents.push("joined")
          return exitCode
        }),
        releaseStdin: () => {
          holderEvents.push("release-stdin")
        },
        kill: (signal = "SIGTERM") => {
          holderEvents.push(signal)
        },
      }
    }

    await provisionerFor(fake.connection, async (milliseconds) => {
      holderEvents.push(`wait-${milliseconds}`)
    }).deploy()

    expect(holderEvents).toEqual([
      "release-stdin",
      "wait-1000",
      "exact-stop",
      "joined",
    ])
    expect(fake.activeLock()).toBeUndefined()
  })

  test("a daemon launcher pid requires exact newline-framed output", async () => {
    const fake = connectionWith((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") {
        return answer(0, "Linux\n")
      }
      if (argv[0] === "uname" && argv[1] === "-m") {
        return answer(0, "x86_64\n")
      }
      if (argv[0] === "id" && argv[1] === "-u") {
        return answer(0, "1000\n")
      }
      if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
        return answer(0)
      }
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") return answer(0, "4242")
      return answer(0)
    })

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(fake.calls.some((argv) => argv[3] === "tend-start-retire")).toBe(
      false,
    )
  })

  test("failed daemon health retires only the captured exact launcher or runtime process", async () => {
    type ProcessState =
      | "runtime-term"
      | "runtime-kill"
      | "runtime-changes-after-term"
      | "runtime-wrong-generation"
      | "runtime-absent-generation"
      | "launcher-term"
      | "near-match"
      | "cleanup-transport-failure"
    const run = async (state: ProcessState) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-start-retire-"))
      const procRoot = join(directory, "proc")
      const pidDirectory = join(procRoot, "4242")
      const signals = join(directory, "signals")
      const signalCommand = join(directory, "signal")
      const runtime = "/tmp/tend-daemon-1000/active/runtime"
      const bundle = "/tmp/tend-daemon-1000/active/daemon.mjs"
      const socket = "/tmp/tend-daemon-1000/tend.sock"
      const stations = "/tmp/tend-daemon-1000/hosted-stations"
      const machine = "brian@dev.internal"
      const decoyCmdline = join(directory, "decoy-cmdline")
      await mkdir(pidDirectory, { recursive: true })
      const initializeProcess = async (startArgv: readonly string[]) => {
        const startLabel = startArgv.indexOf("tend-start")
        expect(startLabel).toBeGreaterThanOrEqual(0)
        const launcherArgv = startArgv.slice(startLabel + 1)
        const runtimeIndex = launcherArgv.indexOf(runtime)
        expect(runtimeIndex).toBeGreaterThan(0)
        const runtimeArgv = launcherArgv.slice(runtimeIndex)
        const wrongMachineArgv = [...runtimeArgv]
        wrongMachineArgv[wrongMachineArgv.indexOf("--machine-id") + 1] =
          "decoy@dev.internal"
        const processArgv =
          state === "launcher-term"
            ? launcherArgv
            : state === "near-match"
              ? wrongMachineArgv
              : runtimeArgv
        await Promise.all([
          writeFile(
            join(pidDirectory, "status"),
            "Name:\ttend-test\nUid:\t1000\t1000\t1000\t1000\n",
          ),
          writeFile(
            join(pidDirectory, "cmdline"),
            new TextEncoder().encode(`${processArgv.join("\0")}\0`),
          ),
          writeFile(
            decoyCmdline,
            new TextEncoder().encode(
              `${wrongMachineArgv.join("\0")}\0`,
            ),
          ),
          symlink(
            state === "launcher-term"
              ? await realpath(launcherArgv[0]!)
              : runtime,
            join(pidDirectory, "exe"),
          ),
        ])
      }
      const signalBehavior =
        state === "runtime-kill"
          ? `if [ "$1" = -KILL ]; then
  rm -f -- "${pidDirectory}/status" "${pidDirectory}/cmdline" "${pidDirectory}/exe"
fi`
          : state === "runtime-changes-after-term"
            ? `if [ "$1" = -TERM ]; then
  cp -- "${decoyCmdline}" "${pidDirectory}/cmdline"
else
  rm -f -- "${pidDirectory}/status" "${pidDirectory}/cmdline" "${pidDirectory}/exe"
fi`
            : `rm -f -- "${pidDirectory}/status" "${pidDirectory}/cmdline" "${pidDirectory}/exe"`
      await writeFile(
        signalCommand,
        `#!/bin/sh
set -eu
printf '%s\n' "$1" >> "${signals}"
${signalBehavior}
`,
        { mode: 0o700 },
      )
      await writeFile(join(directory, "sleep"), "#!/bin/sh\nexit 0\n", {
        mode: 0o700,
      })
      let cleanupCall: readonly string[] | undefined
      let cleanupResult: SshCommandResult | undefined
      let started = false
      const cleanupFailure = new Error("cleanup transport failed")
      const fake = connectionWith(async (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
          return answer(0)
        }
        if (argv[3] === "tend-recover") return answer(0, "missing\n")
        if (argv[0] === "curl") {
          if (!started) return answer(7)
          if (state === "runtime-wrong-generation") {
            return answer(
              0,
              `${JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.8",
                artifactGeneration: "a".repeat(64),
                status: "ready",
              })}\n200\n`,
            )
          }
          if (state === "runtime-absent-generation") {
            return answer(
              0,
              `${JSON.stringify({
                protocolVersion: 1,
                daemonInstanceId: "remote",
                buildId: "0.1.8",
                status: "ready",
              })}\n200\n`,
            )
          }
          return answer(7)
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-artifact-state") return answer(2)
        if (argv[3] === "tend-start") {
          await initializeProcess(argv)
          started = true
          return answer(0)
        }
        if (argv[3] === "tend-start-retire") {
          cleanupCall = argv
          if (state === "cleanup-transport-failure") throw cleanupFailure
          const signalIndex = argv.indexOf("kill")
          const executedArgv = [...argv]
          executedArgv[signalIndex - 1] = procRoot
          executedArgv[signalIndex] = signalCommand
          const executed = Bun.spawnSync(executedArgv, {
            env: {
              ...process.env,
              PATH: `${directory}:${process.env.PATH ?? ""}`,
            },
            stdout: "pipe",
            stderr: "pipe",
          })
          cleanupResult = {
            exitCode: executed.exitCode,
            stdout: new TextDecoder().decode(executed.stdout),
            stderr: new TextDecoder().decode(executed.stderr),
          }
          return cleanupResult
        }
        return answer(0)
      })

      let observed: unknown
      try {
        await provisionerFor(fake.connection).deploy()
      } catch (error) {
        observed = error
      }
      const signalContents = (await Bun.file(signals).exists())
        ? await Bun.file(signals).text()
        : ""
      const outcome = {
        cleanupCall,
        cleanupFailure,
        cleanupResult,
        observed,
        signalContents,
      }
      await rm(directory, { recursive: true, force: true })
      return outcome
    }

    for (const state of [
      "runtime-term",
      "launcher-term",
      "runtime-wrong-generation",
      "runtime-absent-generation",
    ] as const) {
      const exact = await run(state)
      const signalIndex = exact.cleanupCall?.indexOf("kill") ?? -1
      expect(
        exact.cleanupCall?.slice(signalIndex - 1, signalIndex + 1),
      ).toEqual(["/proc", "kill"])
      expect(exact.cleanupCall?.[2]).toContain(
        'daemon_cmdline_matches "$@"',
      )
      expect(exact.cleanupCall).toContain(
        "/tmp/tend-daemon-1000/active/manifest",
      )
      expect(exact.cleanupResult).toEqual(answer(0))
      expect(exact.signalContents).toBe("-TERM\n")
      expect(exact.observed).toBeInstanceOf(Error)
      expect(exact.observed).not.toBeInstanceOf(AggregateError)
    }

    const kill = await run("runtime-kill")
    expect(kill.cleanupResult).toEqual(answer(0))
    expect(kill.signalContents).toBe("-TERM\n-KILL\n")
    expect(kill.observed).not.toBeInstanceOf(AggregateError)

    const changed = await run("runtime-changes-after-term")
    expect(changed.cleanupResult).toEqual(answer(0))
    expect(changed.signalContents).toBe("-TERM\n")
    expect(changed.observed).not.toBeInstanceOf(AggregateError)

    const nearMatch = await run("near-match")
    expect(nearMatch.cleanupCall).toBeDefined()
    expect(nearMatch.signalContents).toBe("")
    expect(nearMatch.observed).toBeInstanceOf(AggregateError)
    expect((nearMatch.observed as AggregateError).message).toStartWith(
      'The machine "brian@dev.internal" is unreachable. The started daemon did not become ready within 120 s. Remote daemon log tail:',
    )
    expect((nearMatch.observed as AggregateError).errors).toHaveLength(2)

    const transportFailure = await run("cleanup-transport-failure")
    expect(transportFailure.observed).toBeInstanceOf(AggregateError)
    const aggregate = transportFailure.observed as AggregateError
    expect(aggregate.message).toStartWith(
      'The machine "brian@dev.internal" is unreachable. The started daemon did not become ready within 120 s.',
    )
    expect(aggregate.errors).toHaveLength(2)
    expect(aggregate.errors[0]).toBeInstanceOf(Error)
    expect((aggregate.errors[0] as Error).message).toBe(aggregate.message)
    expect(aggregate.errors[1]).toBe(transportFailure.cleanupFailure)
  }, 30_000)

  test("normal and damaged-active retirement signal only an exact daemon identity", async () => {
    const capture = async (kind: "normal" | "recovery") => {
      let running = true
      let started = false
      let recoveries = 0
      const updateEvents: string[] = []
      const fake = connectionWith((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
        if (argv[3] === "tend-recovery-mutation-check") {
          return answer(kind === "recovery" ? 2 : 0)
        }
        if (argv[3] === "tend-recover") {
          recoveries += 1
          return answer(
            0,
            kind === "recovery" && recoveries === 1
              ? "invalid\n"
              : kind === "normal"
                ? "valid\n"
                : "missing\n",
          )
        }
        if (argv[0] === "curl") {
          if (!running) return answer(7)
          return answer(
            0,
            artifactHealth(kind === "normal" && !started ? "0.1.7" : "0.1.8"),
          )
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-artifact-state") return answer(0)
        if (argv[3] === "tend-retire" || argv[3] === "tend-retire-recovery") {
          updateEvents.push("retire")
          running = false
        }
        if (argv[3] === "tend-start") {
          running = true
          started = true
        }
        return answer(0)
      })

      await provisionerFor(fake.connection, undefined, async socket => {
        expect(socket).toBe("/tmp/tend-ssh-501/remote.sock")
        expect(running).toBe(true)
        updateEvents.push("prepare")
        return {
          alive: () => running,
          commit: async () => {
            throw new Error("A remote force hold must not be committed.")
          },
          close: async () => {
            expect(running).toBe(false)
            updateEvents.push("release")
          },
        }
      }).deploy()
      expect(updateEvents).toEqual(["prepare", "retire", "release"])

      const label = kind === "normal" ? "tend-retire" : "tend-retire-recovery"
      const call = fake.calls.find((argv) => argv[3] === label)
      expect(call).toBeDefined()
      return call!
    }

    const directory = await mkdtemp(join(tmpdir(), "tend-retire-exact-"))
    const active = join(directory, "active")
    const runtime = join(active, "runtime")
    const bundle = join(active, "daemon.mjs")
    const manifest = join(active, "manifest")
    const socket = join(directory, "tend.sock")
    const stations = join(directory, "stations")
    const daemonLock = join(directory, "tend.sock.lock")
    const procRoot = join(directory, "proc")
    const pidDirectory = join(procRoot, "4242")
    const signals = join(directory, "signals")
    const signalCommand = join(directory, "signal")
    const fakeStat = join(directory, "stat")
    const daemonArgv = [
      runtime,
      bundle,
      "--socket-path",
      socket,
      "--stations-directory",
      stations,
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      manifest,
    ]
    await Promise.all([
      mkdir(pidDirectory, { recursive: true }),
      mkdir(active, { recursive: true }),
    ])
    await Promise.all([
      writeFile(runtime, "runtime"),
      writeFile(bundle, "bundle"),
      writeFile(daemonLock, '{"version":1,"pid":4242,"uid":1000}'),
      writeFile(
        fakeStat,
        `#!/bin/sh
set -eu
case "$2" in
  %u) printf '1000\n' ;;
  %a) printf '600\n' ;;
  %s) wc -c < "$3" ;;
  *) exit 1 ;;
esac
`,
        { mode: 0o700 },
      ),
      writeFile(
        signalCommand,
        `#!/bin/sh
set -eu
printf '%s\n' "$1" >> "${signals}"
rm -f -- "${pidDirectory}/status" "${pidDirectory}/cmdline" "${pidDirectory}/exe"
`,
        { mode: 0o700 },
      ),
    ])

    const installProcess = async (
      argv: readonly string[],
      executable: string,
    ) => {
      await rm(join(pidDirectory, "exe"), { force: true })
      await Promise.all([
        writeFile(
          join(pidDirectory, "status"),
          "Name:\ttend-test\nUid:\t1000\t1000\t1000\t1000\n",
        ),
        writeFile(
          join(pidDirectory, "cmdline"),
          new TextEncoder().encode(`${argv.join("\0")}\0`),
        ),
        symlink(executable, join(pidDirectory, "exe")),
        writeFile(signals, ""),
      ])
    }

    try {
      for (const kind of ["normal", "recovery"] as const) {
        const captured = await capture(kind)
        expect(captured.slice(6, 8)).toEqual(["/proc", "kill"])
        const execute = () =>
          Bun.spawnSync(
            [
              "sh",
              "-c",
              captured[2]!,
              captured[3]!,
              daemonLock,
              "1000",
              procRoot,
              signalCommand,
              ...daemonArgv,
            ],
            {
              env: {
                ...process.env,
                PATH: `${directory}:${process.env.PATH ?? ""}`,
              },
              stdout: "pipe",
              stderr: "pipe",
            },
          )

        await installProcess(
          daemonArgv,
          kind === "recovery" ? `${runtime} (deleted)` : runtime,
        )
        const exact = execute()
        expect({
          exitCode: exact.exitCode,
          stderr: new TextDecoder().decode(exact.stderr),
          signals: await readFile(signals, "utf8"),
        }).toEqual({ exitCode: 0, stderr: "", signals: "-TERM\n" })

        const wrongMachineArgv = [...daemonArgv]
        wrongMachineArgv[wrongMachineArgv.indexOf("--machine-id") + 1] =
          "decoy@dev.internal"
        await installProcess(
          wrongMachineArgv,
          kind === "recovery" ? `${runtime} (deleted)` : runtime,
        )
        const refused = execute()
        expect({
          exitCode: refused.exitCode,
          signals: await readFile(signals, "utf8"),
        }).toEqual({ exitCode: 1, signals: "" })
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("damaged active custody without an update hold refuses before recovery retirement", async () => {
    let recoveries = 0
    let retired = false
    const fake = connectionWith(argv => {
      if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
      if (argv[3] === "tend-recovery-mutation-check") return answer(2)
      if (argv[3] === "tend-recover") {
        recoveries += 1
        return answer(0, recoveries === 1 ? "invalid\n" : "missing\n")
      }
      if (argv[0] === "curl") return answer(0, artifactHealth())
      if (argv[3] === "tend-retire-recovery") retired = true
      return answer(0)
    })
    await expect(provisionerFor(fake.connection, undefined, async () => {
      throw new Error("The remote daemon has no update hold route.")
    }).deploy()).rejects.toThrow(/no update hold route/)
    expect(retired).toBe(false)
    expect(fake.calls.some(argv => argv[3] === "tend-discard-invalid-active")).toBe(false)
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
        releaseStdin: () => {},
        kill: (signal = "SIGTERM") => {
          holderSignals.push(signal)
          if (signal === "SIGKILL") finish(0)
        },
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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

  const platformAnswers = (argv: readonly string[]): SshCommandResult => {
    if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
    if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
    if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
    if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") return answer(0)
    if (argv[3] === "tend-lock-recover") return answer(0)
    if (argv[0] === "curl") return answer(7)
    if (argv[0] === "test") return answer(1)
    throw new Error(`unexpected command: ${argv.join(" ")}`)
  }

  test("a lock whose own holder cannot prove its /proc identity stops the deploy at once and says why", async () => {
    const sharedLock: { token?: string } = {}
    const fake = connectionWith(platformAnswers, sharedLock)
    const runRemote = fake.connection.runRemote
    fake.connection.runRemote = async (argv, options) => {
      const command = transactionCommandArgv(argv)
      if (command[3] === "tend-lock-inspect" && sharedLock.token !== undefined && sharedLock.token === command[7]) {
        fake.calls.push([...command])
        return answer(0, "unproven\n")
      }
      return runRemote(argv, options)
    }
    const failure = await provisionerFor(fake.connection).deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect(String((failure as MachineUnavailable).cause)).toContain("cannot prove its identity in /proc: its user or exact argv differs")
    expect(fake.calls.filter((argv) => argv[3] === "tend-lock-holder")).toHaveLength(1)
    expect(fake.calls.filter((argv) => argv[3] === "tend-lock-recover")).toHaveLength(0)
    expect(sharedLock.token).toBeUndefined()
  })

  test("a lock left behind by a holder that is gone is recovered on release, and the deploy says the holder could not prove itself", async () => {
    const fake = connectionWith(platformAnswers)
    const spawnRemote = fake.connection.spawnRemote
    let leftBehind: string | undefined
    fake.connection.spawnRemote = async (argv) => {
      leftBehind = argv[7]
      return spawnRemote(argv)
    }
    const runRemote = fake.connection.runRemote
    fake.connection.runRemote = async (argv, options) => {
      const command = transactionCommandArgv(argv)
      if (command[3] === "tend-lock-inspect" && leftBehind !== undefined && leftBehind === command[7]) {
        fake.calls.push([...command])
        return answer(0, "unproven\n")
      }
      if (command[3] === "tend-lock-recover") leftBehind = undefined
      return runRemote(argv, options)
    }
    const failure = await provisionerFor(fake.connection).deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect(String((failure as MachineUnavailable).cause)).toContain("or it is gone, killed before its cleanup or its pid reused")
    expect(fake.calls.filter((argv) => argv[3] === "tend-lock-recover")).toHaveLength(1)
    expect(leftBehind).toBeUndefined()
  })

  test("a deploy that cannot take a lock another holder keeps says it waited on that holder", async () => {
    const sharedLock: { token?: string } = { token: "f".repeat(32) }
    const fake = connectionWith(platformAnswers, sharedLock)
    const failure = await provisionerFor(fake.connection).deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect(String((failure as MachineUnavailable).cause)).toContain("another holder kept the machine's provision lock")
  })

  test("a lock holder that never publishes the lock is named as the reason", async () => {
    const fake = connectionWith(platformAnswers)
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      let finish!: (code: number) => void
      return {
        exited: new Promise((resolve) => { finish = resolve }),
        releaseStdin: () => finish(0),
        kill: () => finish(0),
      }
    }
    const failure = await provisionerFor(fake.connection).deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect(String((failure as MachineUnavailable).cause)).toContain("never published the machine's provision lock")
  })

  test("a rejected acquisition quiesces its late-published holder before a retry", async () => {
    const sharedLock: { token?: string } = {}
    let firstHolder = true
    let firstToken: string | undefined
    let firstHolderRetired = false
    let latePublicationObserved = false
    let started = false
    let forwards = 0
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
      if (argv[3] === "tend-recover") return answer(0, "missing\n")
      if (argv[3] === "tend-lock-stop") {
        if (sharedLock.token === argv[7]) sharedLock.token = undefined
        return answer(0)
      }
      if (argv[0] === "curl") {
        return started
          ? answer(
              0,
              artifactHealth(),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    }, sharedLock)
    const runRemote = fake.connection.runRemote.bind(fake.connection)
    fake.connection.runRemote = async (argv, options) => {
      if (
        argv[3] === "tend-lock-inspect" &&
        firstHolderRetired &&
        !latePublicationObserved
      ) {
        fake.calls.push([...argv])
        latePublicationObserved = true
        sharedLock.token = firstToken
        return answer(0, "missing\n")
      }
      return runRemote(argv, options)
    }
    const spawnRemote = fake.connection.spawnRemote.bind(fake.connection)
    fake.connection.spawnRemote = async (argv) => {
      if (!firstHolder || argv[3] !== "tend-lock-holder") {
        return spawnRemote(argv)
      }
      firstHolder = false
      fake.calls.push([...argv])
      firstToken = argv[7]!
      let finish!: (exitCode: number) => void
      return {
        exited: new Promise((resolve) => {
          finish = resolve
        }),
        releaseStdin: () => {
          firstHolderRetired = true
          finish(0)
        },
        kill: () => {
          firstHolderRetired = true
          finish(0)
        },
      }
    }
    fake.connection.forward = async () => {
      forwards += 1
    }
    const provisioner = provisionerFor(fake.connection)

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(fake.calls.some((argv) => argv[3] === "tend-artifact-state")).toBe(
      false,
    )
    expect(latePublicationObserved).toBe(true)
    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(sharedLock.token).toBeUndefined()
    expect(forwards).toBe(1)
  })

  test("a rejected acquisition fails while its exact pathless holder survives the quiescence bound", async () => {
    let holderInspections = 0
    let holderInspectCommand: string[] | undefined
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
      if (argv[3] === "tend-lock-holder-inspect") {
        fake.calls.push([...argv])
        holderInspectCommand ??= [...argv]
        holderInspections += 1
        return answer(0, "present\n")
      }
      return runRemote(argv, options)
    }
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      let finish!: (exitCode: number) => void
      return {
        exited: new Promise((resolve) => {
          finish = resolve
        }),
        releaseStdin: () => {},
        kill: () => finish(0),
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(holderInspections).toBe(50)
    expect(fake.calls.some((argv) => argv[3] === "tend-artifact-state")).toBe(
      false,
    )

    if (holderInspectCommand === undefined) {
      throw new Error("holder inspection was not issued")
    }
    const command: string[] = holderInspectCommand
    expectExactTransactionGate(command[2])
    expect(command[9]).toBe("/proc")
    expect(command[10]).toBe("/tmp/tend-daemon-1000/provision.gate")
    if (process.platform !== "linux") return
    const directory = await mkdtemp(join(tmpdir(), "tend-holder-inspect-"))
    const procRoot = join(directory, "proc")
    const procPid = join(procRoot, "4242")
    const lock = join(directory, "provision.lock")
    const gate = join(directory, "provision.gate")
    const uid = String(process.getuid?.() ?? 0)
    try {
      await mkdir(procRoot)
      await mkdir(procPid)
      await writeFile(gate, "", { mode: 0o600 })
      await writeFile(
        join(procPid, "status"),
        `Name:\tholder\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\n`,
      )
      const expectedArgv =
        [
          "sh",
          "-c",
          command[8]!,
          "tend-lock-holder",
          directory,
          lock,
          uid,
          command[7]!,
          gate,
        ].join("\0") + "\0"
      await writeFile(join(procPid, "cmdline"), expectedArgv)
      const inspect = (script: string) =>
        Bun.spawnSync([
          "sh",
          "-c",
          script,
          command[3]!,
          directory,
          lock,
          uid,
          command[7]!,
          command[8]!,
          procRoot,
          gate,
        ])
      const present = inspect(command[2]!)
      expect(present.stderr.toString()).toBe("")
      expect(present.exitCode).toBe(0)
      expect(present.stdout.toString()).toBe("present\n")
      await writeFile(join(procPid, "cmdline"), "changed\0")
      const missing = inspect(command[2]!)
      expect(missing.exitCode).toBe(0)
      expect(missing.stdout.toString()).toBe("missing\n")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a rejected acquisition detects its pathless holder behind a busy lock", async () => {
    const concurrentOwner = "fedcba9876543210fedcba9876543210"
    const sharedLock = { token: concurrentOwner }
    let holderInspections = 0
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
    }, sharedLock)
    const runRemote = fake.connection.runRemote.bind(fake.connection)
    fake.connection.runRemote = async (argv, options) => {
      if (argv[3] === "tend-lock-holder-inspect") {
        fake.calls.push([...argv])
        holderInspections += 1
        return answer(0, "present\n")
      }
      return runRemote(argv, options)
    }
    fake.connection.spawnRemote = async (argv) => {
      fake.calls.push([...argv])
      let finish!: (exitCode: number) => void
      return {
        exited: new Promise((resolve) => {
          finish = resolve
        }),
        releaseStdin: () => {},
        kill: () => finish(0),
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(holderInspections).toBe(50)
    expect(fake.activeLock()).toBe(concurrentOwner)
    expect(fake.calls.some((argv) => argv[3] === "tend-artifact-state")).toBe(
      false,
    )
  })

  test("undefined acquisition failures remain observable and retryable", async () => {
    const fixture = (releaseFails: boolean) => {
      const sharedLock: { token?: string } = {}
      const cleanup = new Error("acquisition cleanup failed")
      let acquisitionFailed = false
      let started = false
      const fake = connectionWith((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (
          argv[3] === "tend-preflight" ||
          argv[3] === "tend-prepare" ||
          argv[3] === "tend-recovery-mutation-check" ||
          argv[3] === "tend-gc"
        ) {
          return answer(0)
        }
        if (argv[3] === "tend-recover") return answer(0, "missing\n")
        if (argv[3] === "tend-lock-stop") {
          if (sharedLock.token === argv[7]) sharedLock.token = undefined
          return answer(0)
        }
        if (argv[0] === "curl") {
          return started
            ? answer(
                0,
                artifactHealth(),
              )
            : answer(7)
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-artifact-state") return answer(2)
        if (argv[3] === "tend-start") started = true
        return answer(0)
      }, sharedLock)
      const runRemote = fake.connection.runRemote.bind(fake.connection)
      fake.connection.runRemote = async (argv, options) => {
        if (argv[3] === "tend-lock-inspect" && !acquisitionFailed) {
          fake.calls.push([...argv])
          acquisitionFailed = true
          throw undefined
        }
        if (
          argv[3] === "tend-lock-inspect" &&
          releaseFails &&
          acquisitionFailed
        ) {
          fake.calls.push([...argv])
          throw cleanup
        }
        return runRemote(argv, options)
      }
      return {
        cleanup,
        provisioner: provisionerFor(fake.connection),
        sharedLock,
      }
    }
    const capture = async (
      provisioner: ReturnType<typeof provisionerFor>,
    ): Promise<{ readonly error: unknown }> => {
      let captured: { readonly error: unknown } | undefined
      try {
        await provisioner.deploy()
      } catch (error) {
        captured = { error }
      }
      expect(captured).toBeDefined()
      return captured!
    }

    const retryable = fixture(false)
    expect((await capture(retryable.provisioner)).error).toBeUndefined()
    expect(retryable.sharedLock.token).toBeUndefined()
    await expect(retryable.provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })

    const joined = fixture(true)
    const combined = (await capture(joined.provisioner)).error
    expect(combined).toBeInstanceOf(AggregateError)
    expect((combined as AggregateError).errors).toEqual([
      undefined,
      joined.cleanup,
    ])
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
        releaseStdin: () => {},
        kill: (signal = "SIGTERM") => holderSignals.push(signal),
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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
        releaseStdin: () => {},
        kill: (signal = "SIGTERM") => {
          holderSignals.push(signal)
          finish(0)
        },
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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
        const command = transactionCommandArgv(argv)
        calls.push([...command])
        if (command.includes("tend-user-environment-probe")) {
          return answer(0, "tend-user-environment-ready\n")
        }
        if (command.includes("tend-user-home-probe")) {
          return answer(0, passwdRecord)
        }
        if (command[3] === "tend-remote-state-authority") {
          return answer(0, "legacy-v1\n")
        }
        if (command[0] === "uname" && command[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (command[0] === "uname" && command[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (command[0] === "id" && command[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (command[3] === "tend-gate-inspect") return answer(0)
        if (command[3] === "tend-lock-inspect") {
          return answer(
            0,
            stale
              ? "stale\n"
              : ownedToken === undefined
                ? "missing\n"
                : ownedToken === command[7]
                  ? "mine\n"
                  : "busy\n",
          )
        }
        if (command[3] === "tend-lock-holder-inspect") {
          return answer(
            0,
            ownedToken === command[7] ? "present\n" : "missing\n",
          )
        }
        if (command[3] === "tend-lock-recover") {
          stale = false
          return answer(0)
        }
        if (command[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
        if (command[3] === "tend-recover") return answer(0, "missing\n")
        if (command[0] === "curl") {
          return started
            ? answer(
                0,
                artifactHealth(),
              )
            : answer(7)
        }
        if (command[0] === "test") return answer(1)
        if (command[3] === "tend-artifact-state") return answer(2)
        if (command[3] === "tend-start") {
          started = true
          return answer(0, "4242\n")
        }
        return answer(0)
      },
      spawnRemote: async (argv) => {
        calls.push([...argv])
        const token = argv[7]!
        if (stale) {
          return {
            exited: Promise.resolve(75),
            releaseStdin: () => {},
            kill: () => {},
          }
        }
        ownedToken = token
        let finish!: (code: number) => void
        return {
          exited: new Promise((resolve) => {
            finish = resolve
          }),
          releaseStdin: () => {
            ownedToken = undefined
            finish(0)
          },
          kill: () => {
            ownedToken = undefined
            finish(0)
          },
        }
      },
      forward: async () => {},
      wrapAttach: (command) => command,
    }

    await provisionerFor(connection).deploy()

    const holders = calls.filter((argv) => argv[3] === "tend-lock-holder")
    const recovery = calls.find((argv) => argv[3] === "tend-lock-recover")
    expect(holders).toHaveLength(2)
    expect(holders[0]?.[2]).toContain("IFS= read -r _ || true")
    expect(holders[0]?.[2]).not.toContain("cat >/dev/null")
    expect(holders[0]?.[2]).not.toMatch(/\b(?:lease|expires|date)\b/)
    expect(recovery?.[2]).toContain('"/proc/$pid/status"')
    expect(recovery?.[2]).toContain('"/proc/$pid/cmdline"')
    expect(recovery?.[2]).toContain("flock -x 9")
    expect(recovery?.[2]).toContain("*[!0-9a-f]*|'') exit 1")
    expect(recovery?.[2]).toContain('[ "${#token}" = 32 ]')
    expect(recovery?.[2]).toContain(canonicalTransactionPidAssertion)
    expect(recovery?.[2]).toContain('stat -c %u "$candidate"')
    expect(recovery?.[2]).toContain('stat -c %a "$candidate"')
    expect(recovery?.[2]).toContain('stat -c %s "$candidate"')
    expect(ownedToken).toBeUndefined()
    if (process.platform !== "linux" || Bun.which("flock") === null) return

    const directory = await mkdtemp(join(tmpdir(), "tend-lock-holder-"))
    const fakeBin = join(directory, "bin")
    const lockRoot = join(directory, "state")
    const lockPath = join(lockRoot, "provision.lock")
    const gatePath = join(lockRoot, "provision.gate")
    const token = "0123456789abcdef0123456789abcdef"
    const uid = String(process.getuid?.() ?? 0)
    await mkdir(fakeBin)
    await mkdir(lockRoot)
    await writeFile(gatePath, "", { mode: 0o600 })
    await writeFile(
      join(fakeBin, "stat"),
      '#!/bin/sh\nexec /usr/bin/stat "$@"\n',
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
        gatePath,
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
      while (processHolder.exitCode === null) {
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
      expect(await processHolder.exited).toBe(0)
      expect(await Bun.file(lockPath).exists()).toBe(false)
    } finally {
      processHolder.kill("SIGKILL")
      await processHolder.exited.catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test.skipIf(process.platform !== "linux" || Bun.which("flock") === null)(
    "stale recovery re-proves replacement ownership, canonical PIDs, and closing markers under the exclusive gate",
    async () => {
      const stopAfterCapture = new Error("captured stale recovery")
      let recoveryScript: string | undefined
      let holderScript: string | undefined
      const connection: SshConnection = {
        id: "brian@dev.internal",
        host: "dev-brian",
        controlPath: "/tmp/tend-ssh-501/master.ctl",
        ensureMaster: async () => {},
        runRemote: async (argv) => {
          const command = transactionCommandArgv(argv)
          if (command.includes("tend-user-environment-probe")) {
            return answer(0, "tend-user-environment-ready\n")
          }
          if (command.includes("tend-user-home-probe")) {
            return answer(0, passwdRecord)
          }
          if (command[3] === "tend-remote-state-authority") {
            return answer(0, "legacy-v1\n")
          }
          if (command[0] === "uname" && command[1] === "-s") {
            return answer(0, "Linux\n")
          }
          if (command[0] === "uname" && command[1] === "-m") {
            return answer(0, "x86_64\n")
          }
          if (command[0] === "id" && command[1] === "-u") {
            return answer(0, "1000\n")
          }
          if (
            command[3] === "tend-preflight" ||
            command[3] === "tend-root-inspect" ||
            command[3] === "tend-gate-inspect"
          ) {
            return answer(0)
          }
          if (command[3] === "tend-lock-inspect") {
            return answer(0, "stale\n")
          }
          if (command[3] === "tend-lock-holder-inspect") {
            return answer(0, "missing\n")
          }
          if (command[3] === "tend-lock-recover") {
            recoveryScript = command[2]
            throw stopAfterCapture
          }
          throw new Error(`unexpected command: ${command.join(" ")}`)
        },
        spawnRemote: async (argv) => {
          holderScript = argv[2]
          return {
            exited: Promise.resolve(75),
            releaseStdin: () => {},
            kill: () => {},
          }
        },
        forward: async () => {},
        wrapAttach: (command) => command,
      }
      await expect(provisionerFor(connection).deploy()).rejects.toThrow(
        "captured stale recovery",
      )
      expect(recoveryScript).toBeDefined()
      expect(holderScript).toBeDefined()
      if (recoveryScript === undefined || holderScript === undefined) return
      expectExactTransactionGate(recoveryScript)
      expect(recoveryScript).toContain(canonicalTransactionPidAssertion)

      const root = await mkdtemp(join(tmpdir(), "tend-stale-reproof-"))
      const gate = join(root, "provision.gate")
      const lock = join(root, "provision.lock")
      const ready = join(root, "shared-ready")
      const validToken = "0123456789abcdef0123456789abcdef"
      const validCandidate = join(root, `provision.owner-${validToken}`)
      const uid = String(process.getuid?.() ?? 0)
      await writeFile(gate, "", { mode: 0o600 })
      await writeFile(validCandidate, `${validToken} 999999999 ${uid}\n`, {
        mode: 0o600,
      })
      await link(validCandidate, lock)

      const blocker = Bun.spawn(
        [
          "flock",
          "-s",
          gate,
          "sh",
          "-c",
          'printf ready > "$1"; cat >/dev/null',
          "tend-test-shared-gate",
          ready,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      let recovery: ReturnType<typeof Bun.spawn> | undefined
      try {
        await waitForPath(ready)
        recovery = Bun.spawn(
          [
            "sh",
            "-c",
            recoveryScript,
            "tend-lock-recover",
            root,
            lock,
            uid,
            holderScript,
            gate,
          ],
          { stdout: "ignore", stderr: "pipe" },
        )
        await Bun.sleep(50)
        expect(recovery.exitCode).toBeNull()

        await rm(lock)
        await rm(validCandidate)
        const replacementToken = "not-a-hex-token"
        const replacementCandidate = join(
          root,
          `provision.owner-${replacementToken}`,
        )
        await writeFile(
          replacementCandidate,
          `${replacementToken} 999999999 ${uid}\n`,
          { mode: 0o600 },
        )
        await link(replacementCandidate, lock)

        blocker.stdin.end()
        expect(await blocker.exited).toBe(0)
        expect(await recovery.exited).not.toBe(0)
        expect(await Bun.file(lock).exists()).toBe(true)
        expect(await Bun.file(replacementCandidate).exists()).toBe(true)
      } finally {
        blocker.kill()
        recovery?.kill()
        await blocker.exited.catch(() => undefined)
        await recovery?.exited.catch(() => undefined)
        await rm(root, { recursive: true, force: true })
      }

      const liveRoot = await mkdtemp(join(tmpdir(), "tend-live-closing-"))
      const liveGate = join(liveRoot, "provision.gate")
      const liveLock = join(liveRoot, "provision.lock")
      const liveCandidate = join(liveRoot, `provision.owner-${validToken}`)
      const liveClosing = join(liveRoot, `provision.closing-${validToken}`)
      const fakeBin = join(liveRoot, "bin")
      const fakeFlock = join(fakeBin, "flock")
      const flockReady = join(liveRoot, "flock-ready")
      const flockRelease = join(liveRoot, "flock-release")
      const realFlock = Bun.which("flock")
      if (realFlock === null) return
      await mkdir(fakeBin)
      await writeFile(liveGate, "", { mode: 0o600 })
      await writeFile(
        fakeFlock,
        `#!/bin/sh
if [ "$1" = -x ] && [ "$2" = 9 ]; then
  printf ready > "$TEND_FLOCK_READY"
  while [ ! -e "$TEND_FLOCK_RELEASE" ]; do sleep 0.01; done
fi
exec ${realFlock} "$@"
`,
      )
      await chmod(fakeFlock, 0o700)
      const liveHolder = Bun.spawn(
        [
          "sh",
          "-c",
          holderScript,
          "tend-lock-holder",
          liveRoot,
          liveLock,
          uid,
          validToken,
          liveGate,
        ],
        {
          env: {
            ...process.env,
            PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
            TEND_FLOCK_READY: flockReady,
            TEND_FLOCK_RELEASE: flockRelease,
          },
          stdin: "pipe",
          stdout: "ignore",
          stderr: "pipe",
        },
      )
      let liveStderr = ""
      const liveStderrDrained = new Response(liveHolder.stderr)
        .text()
        .then((drained) => {
          liveStderr = drained
        })
        .catch(() => undefined)
      const throwLiveHolderExit = async (
        path: string,
        exitCode: number,
      ): Promise<void> => {
        await liveStderrDrained
        throw new Error(
          `live holder exited with ${exitCode} before ${path}; stderr=${liveStderr}`,
        )
      }
      const waitForLiveMilestone = async (path: string): Promise<void> => {
        for (;;) {
          const exitCode = liveHolder.exitCode
          if (exitCode !== null) {
            await throwLiveHolderExit(path, exitCode)
          }
          if (await Bun.file(path).exists()) return
          await Bun.sleep(5)
        }
      }
      try {
        await waitForLiveMilestone(liveLock)
        liveHolder.stdin.end()
        await waitForLiveMilestone(flockReady)
        const refused = Bun.spawnSync(
          [
            "sh",
            "-c",
            recoveryScript,
            "tend-lock-recover",
            liveRoot,
            liveLock,
            uid,
            holderScript,
            liveGate,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        expect(refused.exitCode).toBe(75)
        for (const path of [liveLock, liveCandidate, liveClosing]) {
          expect(await Bun.file(path).exists()).toBe(true)
        }

        await writeFile(flockRelease, "release\n")
        expect(await liveHolder.exited).toBe(0)
        for (const path of [liveLock, liveCandidate, liveClosing]) {
          expect(await Bun.file(path).exists()).toBe(false)
        }
      } finally {
        await writeFile(flockRelease, "release\n").catch(() => undefined)
        liveHolder.stdin.end()
        liveHolder.kill()
        await liveHolder.exited.catch(() => undefined)
        await rm(liveRoot, { recursive: true, force: true })
      }

      const deadRoot = await mkdtemp(join(tmpdir(), "tend-dead-closing-"))
      const deadGate = join(deadRoot, "provision.gate")
      const deadLock = join(deadRoot, "provision.lock")
      const deadToken = "fedcba9876543210fedcba9876543210"
      const deadCandidate = join(deadRoot, `provision.owner-${deadToken}`)
      const deadClosing = join(deadRoot, `provision.closing-${deadToken}`)
      const deadLine = `${deadToken} 999999999 ${uid}\n`
      try {
        await writeFile(deadGate, "", { mode: 0o600 })
        await writeFile(deadCandidate, deadLine, { mode: 0o600 })
        await link(deadCandidate, deadLock)
        await writeFile(deadClosing, deadLine, { mode: 0o600 })
        const recovered = Bun.spawnSync(
          [
            "sh",
            "-c",
            recoveryScript,
            "tend-lock-recover",
            deadRoot,
            deadLock,
            uid,
            holderScript,
            deadGate,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        expect(recovered.exitCode).toBe(0)
        for (const path of [deadLock, deadCandidate, deadClosing]) {
          expect(await Bun.file(path).exists()).toBe(false)
        }
      } finally {
        await rm(deadRoot, { recursive: true, force: true })
      }

      for (const pid of ["0", "00"]) {
        for (const withClosing of [false, true]) {
          const invalidRoot = await mkdtemp(
            join(tmpdir(), "tend-invalid-owner-pid-"),
          )
          const invalidGate = join(invalidRoot, "provision.gate")
          const invalidLock = join(invalidRoot, "provision.lock")
          const invalidToken = "abcdef0123456789abcdef0123456789"
          const invalidCandidate = join(
            invalidRoot,
            `provision.owner-${invalidToken}`,
          )
          const invalidClosing = join(
            invalidRoot,
            `provision.closing-${invalidToken}`,
          )
          const invalidLine = `${invalidToken} ${pid} ${uid}\n`
          try {
            await writeFile(invalidGate, "", { mode: 0o600 })
            await writeFile(invalidCandidate, invalidLine, { mode: 0o600 })
            await link(invalidCandidate, invalidLock)
            if (withClosing) {
              await writeFile(invalidClosing, invalidLine, { mode: 0o600 })
            }
            const beforeCandidate = await stat(invalidCandidate)
            const beforeLock = await stat(invalidLock)

            const refused = Bun.spawnSync(
              [
                "sh",
                "-c",
                recoveryScript,
                "tend-lock-recover",
                invalidRoot,
                invalidLock,
                uid,
                holderScript,
                invalidGate,
              ],
              { stdout: "pipe", stderr: "pipe" },
            )
            expect(refused.exitCode).not.toBe(0)
            expect(await Bun.file(invalidLock).exists()).toBe(true)
            expect(await Bun.file(invalidCandidate).exists()).toBe(true)
            expect(await readFile(invalidLock, "utf8")).toBe(invalidLine)
            expect(await readFile(invalidCandidate, "utf8")).toBe(invalidLine)
            const afterCandidate = await stat(invalidCandidate)
            const afterLock = await stat(invalidLock)
            expect({ dev: afterCandidate.dev, ino: afterCandidate.ino }).toEqual(
              { dev: beforeCandidate.dev, ino: beforeCandidate.ino },
            )
            expect({ dev: afterLock.dev, ino: afterLock.ino }).toEqual({
              dev: beforeLock.dev,
              ino: beforeLock.ino,
            })
            expect(await Bun.file(invalidClosing).exists()).toBe(withClosing)
            if (withClosing) {
              expect(await readFile(invalidClosing, "utf8")).toBe(invalidLine)
            }
          } finally {
            await rm(invalidRoot, { recursive: true, force: true })
          }
        }
      }
    },
    30_000,
  )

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
              artifactHealth(),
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

    await expect(provisionerFor(fake.connection).deploy()).resolves.toEqual({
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
    expectExactTransactionGate(recoveryScript)
    expect(recoveryScript).toContain(canonicalTransactionPidAssertion)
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
      if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
      if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[3] === "tend-recovery-mutation-check") return answer(0)
      if (argv[0] === "curl") return answer(7)
      if (argv[0] === "test") return answer(0)
      if (argv[3] === "tend-socket-recover") return answer(1)
      throw new Error(`mutation reached: ${argv.join(" ")}`)
    })

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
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
      await provisionerFor(fake.connection).deploy()
    } catch (error) {
      observed = error
    }

    expect(observed).toBeInstanceOf(AggregateError)
    expect((observed as AggregateError).message).toBe(primary.message)
    expect((observed as AggregateError).errors).toEqual([primary, cleanup])
  })

  test("undefined transaction failures remain observable alone and ahead of release failure", async () => {
    const run = async (releaseFails: boolean) => {
      const cleanup = new Error("release cleanup failed")
      let transactionFailed = false
      const fake = connectionWith((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") {
          return answer(0)
        }
        if (argv[3] === "tend-recover") {
          transactionFailed = true
          throw undefined
        }
        return answer(0)
      })
      const runRemote = fake.connection.runRemote.bind(fake.connection)
      fake.connection.runRemote = async (argv, options) => {
        if (
          releaseFails &&
          transactionFailed &&
          argv[3] === "tend-lock-inspect"
        ) {
          fake.calls.push([...argv])
          throw cleanup
        }
        return runRemote(argv, options)
      }
      let captured: { readonly error: unknown } | undefined
      try {
        await provisionerFor(fake.connection).deploy()
      } catch (error) {
        captured = { error }
      }
      expect(captured).toBeDefined()
      return { error: captured!.error, cleanup }
    }

    expect((await run(false)).error).toBeUndefined()
    const combined = await run(true)
    expect(combined.error).toBeInstanceOf(AggregateError)
    expect((combined.error as AggregateError).message).toBe(
      "Remote Tend provisioning failed.",
    )
    expect((combined.error as AggregateError).errors).toEqual([
      undefined,
      combined.cleanup,
    ])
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
              artifactHealth(),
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
        releaseStdin: () => {
          const releasedMine = sharedLock.token === token
          holder.releaseStdin()
          if (releasedMine) sharedLock.token = successor
        },
        kill: (signal) => {
          const releasedMine = sharedLock.token === token
          holder.kill(signal)
          if (releasedMine) sharedLock.token = successor
        },
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fake.activeLock()).toBe(successor)
    expect(fake.calls.filter((argv) => argv[3] === "tend-lock-stop")).toEqual(
      [],
    )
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
      if (argv[3] === "tend-previous-build-orphans") return answer(0, "previous-build-orphans-cleared-v1\n")
      if (argv[3] === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
      if (argv[3] === "tend-recover") return answer(0, "valid\n")
      if (argv[0] === "curl") {
        return answer(
          0,
          artifactHealth(),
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
        releaseStdin: () => finishLocal(0),
        kill: () => finishLocal(0),
      }
    }

    await provisionerFor(fake.connection).deploy()
    if (stopCommand === undefined) throw new Error("lock stop was not issued")
    const command: string[] = stopCommand
    const stopScript = command[2]!
    expect(stopScript).toContain(
      '[ "$gate" = "$root/provision.gate" ] || return 1',
    )
    const holderScript = command[8]!
    expect(command.slice(9)).toEqual([
      "/proc",
      "kill",
      "/tmp/tend-daemon-1000/provision.gate",
    ])
    expect(stopScript).toContain("flock -x 9")
    expect(stopScript).toContain(
      `${canonicalTransactionPidAssertion} || return 1`,
    )
    expect(stopScript).toMatch(/flock -x 9[\s\S]*ownership_is_exact/)
    if (process.platform !== "linux" || Bun.which("flock") === null) return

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
        | "pathless-live"
        | "identity-changes-after-term"
        | "kill-success"
        | "survive",
    ) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-lock-stop-"))
      const root = join(directory, "state")
      const lock = join(root, "provision.lock")
      const gate = join(root, "provision.gate")
      const candidate = join(root, `provision.owner-${token}`)
      const procRoot = join(directory, "proc")
      const procPid = join(procRoot, pid)
      const fakeBin = join(directory, "bin")
      const signalLog = join(directory, "signals")
      const graceEntered = join(directory, "grace-entered")
      const graceRelease = join(directory, "grace-release")
      const sharedEntered = join(directory, "shared-entered")
      const sharedRelease = join(directory, "shared-release")
      const signalCommand = join(fakeBin, "signal")
      let sharedGate: ReturnType<typeof Bun.spawn> | undefined
      try {
        await mkdir(root)
        await writeFile(gate, "", { mode: 0o600 })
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
          gate,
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
  pathless-live:-TERM)
    rm -f -- "$TEND_TEST_LOCK" "$TEND_TEST_CANDIDATE" ;;
  identity-changes-after-term:-TERM)
    printf 'changed\\0' > "$TEND_TEST_PROC/cmdline" ;;
  kill-success:-KILL)
    rm -f -- "$TEND_TEST_PROC/status" "$TEND_TEST_PROC/cmdline" ;;
esac
`,
          { mode: 0o700 },
        )
        await writeFile(
          join(fakeBin, "sleep"),
          `#!/bin/sh
if [ "$TEND_TEST_SIGNAL_MODE" != pathless-live ]; then
  exit 0
fi
: > "$TEND_TEST_GRACE_ENTERED"
while [ ! -e "$TEND_TEST_GRACE_RELEASE" ]; do
  /bin/sleep 0.01
done
`,
          { mode: 0o700 },
        )
        if (signalMode === "kill-success") {
          sharedGate = Bun.spawn(
            [
              "flock",
              "-s",
              gate,
              "/bin/sh",
              "-c",
              ': > "$1"; while [ ! -e "$2" ]; do /bin/sleep 0.01; done',
              "tend-test-shared-gate",
              sharedEntered,
              sharedRelease,
            ],
            { stdout: "pipe", stderr: "pipe" },
          )
          await waitForPath(sharedEntered)
        }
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
            gate,
          ],
          {
            env: {
              ...process.env,
              PATH: `${fakeBin}:/bin:/usr/bin`,
              TEND_TEST_CANDIDATE: candidate,
              TEND_TEST_GRACE_ENTERED: graceEntered,
              TEND_TEST_GRACE_RELEASE: graceRelease,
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
        let enteredTermGrace: boolean | undefined
        let runningDuringTermGrace: boolean | undefined
        let lockAbsentDuringTermGrace: boolean | undefined
        let killWaitedForShared: boolean | undefined
        if (signalMode === "pathless-live") {
          for (let attempt = 0; attempt < 500; attempt += 1) {
            if (child.exitCode !== null) break
            if (await Bun.file(graceEntered).exists()) break
            await Bun.sleep(10)
          }
          enteredTermGrace = await Bun.file(graceEntered).exists()
          runningDuringTermGrace = child.exitCode === null
          lockAbsentDuringTermGrace = !(await Bun.file(lock).exists())
          if (runningDuringTermGrace) {
            await rm(join(procPid, "status"))
            await rm(join(procPid, "cmdline"))
            await writeFile(graceRelease, "release\n")
          }
        }
        if (signalMode === "kill-success") {
          const parked = await flockWaitingUnder(child)
          const signals = (await Bun.file(signalLog).exists())
            ? await Bun.file(signalLog).text()
            : ""
          killWaitedForShared =
            parked && child.exitCode === null && signals === "-TERM\n"
          await writeFile(sharedRelease, "release\n")
          await sharedGate?.exited
        }
        const [exitCode, stdout, stderr] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ])
        return {
          exitCode,
          stdout,
          stderr,
          enteredTermGrace,
          runningDuringTermGrace,
          lockAbsentDuringTermGrace,
          killWaitedForShared,
          signals: (await Bun.file(signalLog).exists())
            ? await Bun.file(signalLog).text()
            : "",
          lockExists: await Bun.file(lock).exists(),
        }
      } finally {
        sharedGate?.kill()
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
    expect(await runStop("none", "pathless-live")).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n",
      lockExists: false,
      enteredTermGrace: true,
      runningDuringTermGrace: true,
      lockAbsentDuringTermGrace: true,
    })
    expect(await runStop("none", "identity-changes-after-term")).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n",
      lockExists: true,
    })
    expect(await runStop("none", "kill-success")).toMatchObject({
      exitCode: 0,
      signals: "-TERM\n-KILL\n",
      lockExists: true,
      killWaitedForShared: true,
    })
    expect(await runStop("none", "survive")).toMatchObject({
      exitCode: 1,
      signals: "-TERM\n-KILL\n",
      lockExists: true,
    })
  }, 20_000)

  test("a successor that wins between mine inspection and exact stop is accepted without unlink or failure", async () => {
    const successor = "fedcba9876543210fedcba9876543210"
    const fixture = retainedRemoteHolderFixture((_argv, sharedLock) => {
      sharedLock.token = successor
      return answer(1)
    })

    await expect(
      provisionerFor(fixture.fake.connection).deploy(),
    ).resolves.toEqual({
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

    await expect(
      provisionerFor(fixture.fake.connection).deploy(),
    ).resolves.toEqual({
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

    await expect(
      provisionerFor(fixture.fake.connection).deploy(),
    ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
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
      return {
        exited: new Promise(() => {}),
        releaseStdin: () => {},
        kill: () => {},
      }
    }

    await expect(
      provisionerFor(fixture.fake.connection).deploy(),
    ).rejects.toThrow("An SSH process could not be stopped.")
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

    await expect(provisionerFor(fixture.fake.connection).deploy()).rejects.toBe(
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
      if (transactionCommandArgv(argv)[3] === "tend-recover") throw primary
      return runRemote(argv, options)
    }

    let observed: unknown
    try {
      await provisionerFor(fixture.fake.connection).deploy()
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
              artifactHealth(),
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
        releaseStdin: () => {
          releasing = true
          holder.releaseStdin()
        },
        kill: (signal) => {
          releasing = true
          holder.kill(signal)
        },
      }
    }

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(
      fake.calls.some((argv) => argv[3] === "tend-lock-inspect" && releasing),
    ).toBe(true)
  })

  for (const recoveredState of ["invalid", "missing"] as const) {
    test(`a matching daemon is safely restarted when its durable active pair is ${recoveredState}`, async () => {
      let running = true
      let recoveries = 0
      const updateEvents: string[] = []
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
                artifactHealth(),
              )
            : answer(7)
        }
        if (argv[0] === "test") return answer(1)
        if (argv[3] === "tend-retire-recovery") {
          updateEvents.push("retire")
          running = false
          return answer(0)
        }
        if (argv[3] === "tend-artifact-state") return answer(2)
        if (argv[3] === "tend-start") running = true
        return answer(0)
      })

      await provisionerFor(fake.connection, undefined, async () => {
        expect(running).toBe(true)
        updateEvents.push("prepare")
        return {
          alive: () => running,
          commit: async () => {
            throw new Error("A remote force hold must not be committed.")
          },
          close: async () => {
            expect(running).toBe(false)
            updateEvents.push("release")
          },
        }
      }).deploy()
      expect(updateEvents).toEqual(["prepare", "retire", "release"])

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
        'cmp -s - "$proc_root/$pid/cmdline"',
      )
      expect(fake.calls[retire]?.[2]).toContain(
        'printf \'%s\\0\' "$@"',
      )
      expect(fake.calls[retire]).toContain(
        "/tmp/tend-daemon-1000/active/manifest",
      )
      expect(fake.calls[retire]?.[2]).toContain("$candidate_runtime (deleted)")
      expect(fake.calls[retire]?.[2]).toContain(`"$signal_command" -KILL "$pid"
  attempt=0
  while process_is_exact "$@" && [ "$attempt" -lt 10 ]`)
      expect(fake.calls[retire]?.[2]).toContain(
        `if process_is_exact "$@"; then exit 1; fi`,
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

  test("recovery clears only the predecessor it restores and never sweeps orphan build records", async () => {
    const fake = connectionWith(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") return answer(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m") return answer(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return answer(0, "1000\n")
        if (argv[3] === "tend-preflight" || argv[3] === "tend-prepare") return answer(0)
        if (argv[3] === "tend-recovery-mutation-check") return answer(0)
        if (argv[3] === "tend-recover") return answer(0, "valid\n")
        if (argv[0] === "curl") return answer(0, artifactHealth())
        return answer(0)
      },
      {},
      answer(0, "tend-user-environment-ready\n"),
      answer(0),
      answer(0, `lone-previous active.previous-${"a".repeat(16)} 0.1.7\n`),
    )

    await provisionerFor(fake.connection).deploy()

    const labels = fake.calls.map((argv) =>
      argv[3]?.startsWith("tend-") ? argv[3] : argv[0]!,
    )
    expect(labels).toContain("tend-recovery-previous-inspect")
    expect(labels).toContain("tend-recover")
    expect(labels).not.toContain("tend-previous-build-orphans")
    expect(fake.calls.find((argv) => argv[3] === "tend-recover")?.[8])
      .toBe(`restore:active.previous-${"a".repeat(16)}:0.1.7`)
  })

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
          artifactHealth(),
        )
      }
      return answer(0)
    })
    let bundleRead = false
    const provisioner = createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
      scope: provisionerScope,
      connection: fake.connection,
      buildId: "0.1.8",
      cutoverFloor: "0.1.0",
      bunVersion: "1.3.5",
      localSocketPath: "/tmp/tend-ssh-501/remote.sock",
      readArtifactDescriptor: async () => testArtifacts().descriptor,
      readRuntimeArchive: async () => {
        events.push("runtime-read")
        throw new Error("carried runtime is unreadable")
      },
      readDaemonBundle: async () => {
        events.push("bundle-read")
        bundleRead = true
        return new TextEncoder().encode("daemon")
      },
      ...fakeClock(),
      log: silentLog,
    })

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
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
    const artifactsByBuild = new Map<
      string,
      ReturnType<typeof testArtifacts>
    >()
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
    const updateEvents: string[] = []

    const remote = async (
      argv: readonly string[],
    ): Promise<SshCommandResult> => {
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
        if (activeBuild === undefined) return answer(7)
        const artifacts = artifactsByBuild.get(activeBuild)
        if (artifacts === undefined) throw new Error("missing build artifacts")
        return answer(0, artifactHealth(activeBuild, artifacts))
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
      if (argv[3] === "tend-retire") {
        expect(activeBuild).toBe("0.1.7-a")
        updateEvents.push("retire")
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
    const make = (connection: SshConnection, buildId: string) => {
      const artifacts = testArtifacts(buildId)
      artifactsByBuild.set(buildId, artifacts)
      const clock = testClock({ startsAt: 0 })
      return createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
        timers: clock.timers,
        now: clock.now,
        scope: provisionerScope,
        connection,
        buildId,
        cutoverFloor: "0.1.0",
        bunVersion: "1.3.5",
        localSocketPath: `/tmp/${buildId}.sock`,
        readArtifactDescriptor: async () => artifacts.descriptor,
        readRuntimeArchive: async () => artifacts.runtimeArchive,
        readDaemonBundle: async () => artifacts.daemonBundle,
        openUpdateHold: async socket => {
          expect(socket).toBe(`/tmp/${buildId}.sock`)
          expect(activeBuild).toBe("0.1.7-a")
          expect(sharedLock.token).toBeDefined()
          updateEvents.push("prepare")
          return {
            alive: () => sharedLock.token !== undefined,
            commit: async () => {
              throw new Error("A remote force hold must not be committed.")
            },
            close: async () => {
              expect(updateEvents).toEqual(["prepare", "retire"])
              updateEvents.push("release")
            },
          }
        },
        sleep: async () => Bun.sleep(1),
      })
    }

    const firstDeployment = make(first.connection, "0.1.7-a").deploy()
    await firstMutation
    const secondDeployment = make(second.connection, "0.1.7-b").deploy()
    await Promise.resolve()
    releaseFirstMutation()
    await Promise.all([firstDeployment, secondDeployment])

    expect(starts).toEqual(["0.1.7-a", "0.1.7-b"])
    expect(updateEvents).toEqual(["prepare", "retire", "release"])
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
        const command = transactionCommandArgv(argv)
        calls.push([...command])
        if (command.includes("tend-user-environment-probe")) {
          return answer(0, "tend-user-environment-ready\n")
        }
        if (command.includes("tend-user-home-probe")) {
          return answer(0, passwdRecord)
        }
        if (command[3] === "tend-remote-state-authority") {
          return answer(0, "legacy-v1\n")
        }
        const label = command[3]?.startsWith("tend-")
          ? command[3]
          : command[0]!
        if (
          holderExited &&
          label !== "tend-lock-inspect" &&
          label !== "tend-lock-recover"
        ) {
          labelsAfterLoss.push(label)
        }
        if (command[0] === "uname" && command[1] === "-s")
          return answer(0, "Linux\n")
        if (command[0] === "uname" && command[1] === "-m")
          return answer(0, "x86_64\n")
        if (command[0] === "id" && command[1] === "-u")
          return answer(0, "1000\n")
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
                  : lockToken === command[7]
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
        if (label === "tend-recovery-previous-inspect") return answer(0, "no-previous\n")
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
          releaseStdin: () => {
            lockToken = undefined
            finishHolder(0)
          },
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

    await expect(provisionerFor(connection).deploy()).rejects.toThrow(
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

  test("every transaction command is admitted through the stable shared gate without changing launcher identity", async () => {
    const fake = await captureProvisionScripts()
    const holder = fake.rawCalls.find(
      (argv) => argv[3] === "tend-lock-holder",
    )
    const gated = fake.rawCalls.find(
      (argv) => argv[3] === "tend-transaction-command",
    )
    const inspectLock = fake.calls.find(
      (argv) => argv[3] === "tend-lock-inspect",
    )
    const start = fake.calls.find((argv) => argv[3] === "tend-start")
    const gatedStart = fake.rawCalls.find(
      (argv) =>
        argv[3] === "tend-transaction-command" &&
        transactionCommandArgv(argv)[3] === "tend-start",
    )

    expect(holder).toBeDefined()
    expect(holder?.[2]).toContain("IFS= read -r _ || true")
    expect(holder?.[2]).not.toContain("cat >/dev/null")
    expect(holder?.[2]).toContain('flock -x 9')
    expect(holder?.[2]).toContain("provision.closing-$token")
    expect(holder?.[8]).toBe("/tmp/tend-daemon-1000/provision.gate")
    expect(gated).toBeDefined()
    expectExactTransactionGate(gated?.[2])
    expectExactTransactionGate(inspectLock?.[2])
    expect(gated?.[2]).toContain("[1-9][0-9]{0,9}")
    expect(inspectLock?.[2]).toContain(canonicalTransactionPidAssertion)
    expect(gated?.[2]).toContain('exec 9<"$gate"')
    expect(gated?.[2]).toContain('flock -s 9')
    expect(gated?.[2]).toContain('[ ! -e "$closing" ]')
    expect(gated?.[2]).toContain('"/proc/$$/fd/9" -ef "$gate"')
    expect(gated?.[2]).toContain('"$candidate" -ef "$lock"')
    expect(gated?.[2]).toContain('cmp -s - "/proc/$pid/cmdline"')
    expect(gated?.[2]).toContain('exec "$@"')
    expect(gatedStart).toBeDefined()
    expect(start).toBeDefined()
    if (gatedStart === undefined || start === undefined) return
    expect(transactionCommandArgv(gatedStart)).toEqual(start)
    expect(start[2]).toContain(
      '(\n  exec 8>&-\n  exec 9>&-\n  exec nohup "$@" </dev/null >/dev/null 2>&1\n) &',
    )
  })

  test.skipIf(process.platform !== "linux")(
    "the daemon child cannot inherit the transaction gate descriptor",
    async () => {
      const fake = await captureProvisionScripts()
      const startScript = fake.calls.find(
        (argv) => argv[3] === "tend-start",
      )?.[2]
      expect(startScript).toBeDefined()
      if (startScript === undefined) return

      const directory = await mkdtemp(join(tmpdir(), "tend-daemon-gate-fd-"))
      const innerGate = join(directory, "persistent.gate")
      const outerGate = join(directory, "legacy.gate")
      const observed = join(directory, "observed")
      await Promise.all([
        writeFile(innerGate, "", { mode: 0o600 }),
        writeFile(outerGate, "", { mode: 0o600 }),
      ])
      try {
        const launcher = Bun.spawn(
          [
            "/bin/sh",
            "-c",
            `exec 8<"$1"
exec 9<"$2"
shift 2
${startScript}`,
            "tend-test-gate-opener",
            innerGate,
            outerGate,
            "/bin/sh",
            "-c",
            'if [ -e "/proc/$$/fd/8" ] || [ -e "/dev/fd/8" ] || [ -e "/proc/$$/fd/9" ] || [ -e "/dev/fd/9" ]; then printf open > "$1"; else printf closed > "$1"; fi',
            "tend-test-daemon-child",
            observed,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        const [exitCode, stdout, stderr] = await Promise.all([
          launcher.exited,
          new Response(launcher.stdout).text(),
          new Response(launcher.stderr).text(),
        ])
        expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" })
        expect(stdout).toMatch(/^[1-9][0-9]*\n$/)
        await waitForPath(observed)
        expect(await readFile(observed, "utf8")).toBe("closed")
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    },
  )

  test.skipIf(process.platform !== "linux" || Bun.which("flock") === null)(
    "daemon launch keeps cleanup behind the fork while only the persistent child closes the gate",
    async () => {
      const fake = await captureProvisionScripts()
      const holderScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-lock-holder",
      )?.[2]
      const transactionScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-transaction-command",
      )?.[2]
      const startScript = fake.calls.find(
        (argv) => argv[3] === "tend-start",
      )?.[2]
      expect(holderScript).toBeDefined()
      expect(transactionScript).toBeDefined()
      expect(startScript).toBeDefined()
      if (
        holderScript === undefined ||
        transactionScript === undefined ||
        startScript === undefined
      ) {
        return
      }

      const root = await mkdtemp(join(tmpdir(), "tend-start-gate-fork-"))
      const lock = join(root, "provision.lock")
      const gate = join(root, "provision.gate")
      const admitted = join(root, "admitted")
      const releaseFork = join(root, "release-fork")
      const childReady = join(root, "child-ready")
      const childGate = join(root, "child-gate")
      const releaseChild = join(root, "release-child")
      const token = "0123456789abcdef0123456789abcdef"
      const uid = String(process.getuid?.() ?? 0)
      const closing = join(root, `provision.closing-${token}`)
      await writeFile(gate, "", { mode: 0o600 })
      const holder = Bun.spawn(
        [
          "sh",
          "-c",
          holderScript,
          "tend-lock-holder",
          root,
          lock,
          uid,
          token,
          gate,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      let childPid: string | undefined
      let start: ReturnType<typeof Bun.spawn> | undefined
      try {
        await waitForPath(lock)
        const order: string[] = []
        const started = Bun.spawn(
          [
            "sh",
            "-c",
            transactionScript,
            "tend-transaction-command",
            root,
            lock,
            gate,
            uid,
            token,
            holderScript,
            "/bin/sh",
            "-c",
            'printf admitted > "$1"; while [ ! -e "$2" ]; do sleep 0.01; done; shift 2; exec "$@"',
            "tend-test-start-admission",
            admitted,
            releaseFork,
            "/bin/sh",
            "-c",
            startScript,
            "tend-start",
            "/bin/sh",
            "-c",
            'if [ -e "/proc/$$/fd/9" ]; then printf open > "$1"; else printf closed > "$1"; fi; printf ready > "$2"; while [ ! -e "$3" ]; do sleep 0.01; done',
            "tend-test-daemon-child",
            childGate,
            childReady,
            releaseChild,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        start = started
        const startExit = started.exited.then((exitCode) => {
          order.push("start")
          return exitCode
        })
        const holderExit = holder.exited.then((exitCode) => {
          order.push("holder")
          return exitCode
        })
        await waitForPath(admitted)
        holder.stdin.end()
        await waitForPath(closing)
        expect(holder.exitCode).toBeNull()
        expect(await Bun.file(lock).exists()).toBe(true)

        await writeFile(releaseFork, "release\n")
        await waitForPath(childReady)
        const [startCode, holderCode, stdout, stderr] = await Promise.all([
          startExit,
          holderExit,
          new Response(started.stdout).text(),
          new Response(started.stderr).text(),
        ])
        childPid = stdout.trim()
        expect({ startCode, holderCode, stderr }).toEqual({
          startCode: 0,
          holderCode: 0,
          stderr: "",
        })
        expect(order).toEqual(["start", "holder"])
        expect(await readFile(childGate, "utf8")).toBe("closed")
        expect(childPid).toMatch(/^[1-9][0-9]*$/)
        expect(
          Bun.spawnSync([
            "/bin/sh",
            "-c",
            'kill -0 "$1"',
            "tend-test-child-probe",
            childPid!,
          ]).exitCode,
        ).toBe(0)
        expect(await Bun.file(lock).exists()).toBe(false)
        expect(await Bun.file(closing).exists()).toBe(false)

        await writeFile(releaseChild, "release\n")
        let childRetired = false
        for (let attempt = 0; attempt < 200; attempt += 1) {
          const statusPath = `/proc/${childPid}/status`
          if (!(await Bun.file(statusPath).exists())) {
            childRetired = true
            break
          }
          if (/^State:\s+Z/m.test(await Bun.file(statusPath).text())) {
            childRetired = true
            break
          }
          await Bun.sleep(5)
        }
        expect(childRetired).toBe(true)
      } finally {
        await writeFile(releaseChild, "release\n").catch(() => undefined)
        holder.stdin.end()
        holder.kill()
        start?.kill()
        if (childPid !== undefined && /^[1-9][0-9]*$/.test(childPid)) {
          Bun.spawnSync([
            "/bin/sh",
            "-c",
            'kill -KILL "$1"',
            "tend-test-child-retire",
            childPid,
          ])
        }
        await holder.exited.catch(() => undefined)
        await start?.exited.catch(() => undefined)
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  test("the private gate is created once and protected by recovery and GC inventories", async () => {
    const fake = await captureProvisionScripts(answer(2))
    const inspect = fake.calls.find(
      (argv) => argv[3] === "tend-gate-inspect",
    )
    const prepare = fake.calls.find(
      (argv) => argv[3] === "tend-gate-prepare",
    )
    const recover = fake.calls.find((argv) => argv[3] === "tend-recover")
    const recoveryCheck = fake.calls.find(
      (argv) => argv[3] === "tend-recovery-mutation-check",
    )
    const gc = fake.calls.find((argv) => argv[3] === "tend-gc")

    expectExactTransactionGate(recoveryCheck?.[2])

    expect(inspect?.[4]).toBe("/tmp/tend-daemon-1000/provision.gate")
    for (const command of [inspect, prepare]) {
      expect(command?.[2]).toContain("provision.lock")
      expect(command?.[2]).toContain("provision.owner-*")
      expect(command?.[2]).toContain("provision.closing-*")
    }
    for (const command of [inspect, recover, recoveryCheck, gc]) {
      expect(command?.[2]).toContain('stat -c %h')
    }
    for (const command of [recover, recoveryCheck, gc]) {
      expect(command?.[2]).toContain("provision.gate")
    }
    expect(prepare).toBeDefined()
    if (prepare === undefined || process.platform !== "linux") return

    const directory = await mkdtemp(join(tmpdir(), "tend-provision-gate-"))
    const gate = join(directory, "provision.gate")
    const uid = String(process.getuid?.() ?? 0)
    try {
      await writeFile(join(directory, "provision.lock"), "legacy\n", {
        mode: 0o600,
      })
      const legacyInspection = Bun.spawnSync(
        ["/bin/sh", "-c", inspect?.[2] ?? "exit 1", "tend-gate-inspect", gate, uid],
        { stdout: "pipe", stderr: "pipe" },
      )
      expect(legacyInspection.exitCode).toBe(3)
      const legacyPreparation = Bun.spawnSync(
        ["/bin/sh", "-c", prepare[2]!, "tend-gate-prepare", gate, uid],
        { stdout: "pipe", stderr: "pipe" },
      )
      expect(legacyPreparation.exitCode).not.toBe(0)
      expect(await Bun.file(gate).exists()).toBe(false)
      await rm(join(directory, "provision.lock"))

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const created = Bun.spawnSync(
          ["/bin/sh", "-c", prepare[2]!, "tend-gate-prepare", gate, uid],
          { stdout: "pipe", stderr: "pipe" },
        )
        expect(created.exitCode).toBe(0)
      }
      const first = await stat(gate)
      const checked = Bun.spawnSync(
        ["/bin/sh", "-c", inspect?.[2] ?? "exit 1", "tend-gate-inspect", gate, uid],
        { stdout: "pipe", stderr: "pipe" },
      )
      expect(checked.exitCode).toBe(0)
      const second = await stat(gate)
      expect({ dev: second.dev, ino: second.ino }).toEqual({
        dev: first.dev,
        ino: first.ino,
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a missing gate with visible pre-gate ownership fails closed before acquisition", async () => {
    const fake = connectionWith(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return answer(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return answer(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return answer(0, "1000\n")
        }
        if (argv[3] === "tend-preflight") return answer(0)
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      {},
      answer(0, "tend-user-environment-ready\n"),
      answer(3),
    )

    await expect(provisionerFor(fake.connection).deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(
      fake.rawCalls.some((argv) => argv[3] === "tend-gate-prepare"),
    ).toBe(false)
    expect(
      fake.rawCalls.some((argv) => argv[3] === "tend-lock-holder"),
    ).toBe(false)
  })

  test.skipIf(process.platform !== "linux" || Bun.which("flock") === null)(
    "holder EOF waits for an admitted mutation and a late old-token mutation is refused",
    async () => {
      const fake = await captureProvisionScripts()
      const holderScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-lock-holder",
      )?.[2]
      const transactionScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-transaction-command",
      )?.[2]
      expect(holderScript).toBeDefined()
      expect(transactionScript).toBeDefined()
      if (holderScript === undefined || transactionScript === undefined) return

      const root = await mkdtemp(join(tmpdir(), "tend-gate-drain-"))
      const lock = join(root, "provision.lock")
      const gate = join(root, "provision.gate")
      const entered = join(root, "entered")
      const release = join(root, "release")
      const late = join(root, "late")
      const token = "0123456789abcdef0123456789abcdef"
      const uid = String(process.getuid?.() ?? 0)
      const closing = join(root, `provision.closing-${token}`)
      await writeFile(gate, "", { mode: 0o600 })
      const holder = Bun.spawn(
        [
          "sh",
          "-c",
          holderScript,
          "tend-lock-holder",
          root,
          lock,
          uid,
          token,
          gate,
        ],
        { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
      )
      let first: ReturnType<typeof Bun.spawn> | undefined
      let lateAttempt: ReturnType<typeof Bun.spawn> | undefined
      try {
        await waitForPath(lock)
        first = Bun.spawn(
          [
            "sh",
            "-c",
            transactionScript,
            "tend-transaction-command",
            root,
            lock,
            gate,
            uid,
            token,
            holderScript,
            "/bin/sh",
            "-c",
            'printf entered > "$1"; while [ ! -e "$2" ]; do sleep 0.01; done; printf drained >> "$1"',
            "tend-test-mutation",
            entered,
            release,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        await waitForPath(entered)
        holder.stdin.end()
        await waitForPath(closing)
        expect(await Bun.file(lock).exists()).toBe(true)

        lateAttempt = Bun.spawn(
          [
            "sh",
            "-c",
            transactionScript,
            "tend-transaction-command",
            root,
            lock,
            gate,
            uid,
            token,
            holderScript,
            "/bin/sh",
            "-c",
            'printf late > "$1"',
            "tend-test-late-mutation",
            late,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        expect(await lateAttempt.exited).not.toBe(0)
        expect(await Bun.file(late).exists()).toBe(false)

        await writeFile(release, "release\n")
        expect(await first.exited).toBe(0)
        expect(await holder.exited).toBe(0)
        expect(await readFile(entered, "utf8")).toBe("entereddrained")
        expect(await Bun.file(late).exists()).toBe(false)
        expect(await Bun.file(lock).exists()).toBe(false)
        expect(await Bun.file(closing).exists()).toBe(false)
      } finally {
        first?.kill()
        lateAttempt?.kill()
        holder.kill()
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  test.skipIf(process.platform !== "linux" || Bun.which("flock") === null)(
    "holder TERM publishes closing while its custody input remains open",
    async () => {
      const fake = await captureProvisionScripts()
      const holderScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-lock-holder",
      )?.[2]
      const transactionScript = fake.rawCalls.find(
        (argv) => argv[3] === "tend-transaction-command",
      )?.[2]
      expect(holderScript).toBeDefined()
      expect(transactionScript).toBeDefined()
      if (holderScript === undefined || transactionScript === undefined) return

      const root = await mkdtemp(join(tmpdir(), "tend-gate-term-drain-"))
      const lock = join(root, "provision.lock")
      const gate = join(root, "provision.gate")
      const entered = join(root, "entered")
      const release = join(root, "release")
      const token = "0123456789abcdef0123456789abcdef"
      const uid = String(process.getuid?.() ?? 0)
      const closing = join(root, `provision.closing-${token}`)
      await writeFile(gate, "", { mode: 0o600 })
      const holder = Bun.spawn(
        [
          "sh",
          "-c",
          holderScript,
          "tend-lock-holder",
          root,
          lock,
          uid,
          token,
          gate,
        ],
        { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
      )
      let admitted: ReturnType<typeof Bun.spawn> | undefined
      try {
        await waitForPath(lock)
        admitted = Bun.spawn(
          [
            "sh",
            "-c",
            transactionScript,
            "tend-transaction-command",
            root,
            lock,
            gate,
            uid,
            token,
            holderScript,
            "/bin/sh",
            "-c",
            'printf entered > "$1"; while [ ! -e "$2" ]; do sleep 0.01; done',
            "tend-test-term-admission",
            entered,
            release,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )
        await waitForPath(entered)

        holder.kill("SIGTERM")
        await waitForPath(closing)
        expect(await Bun.file(lock).exists()).toBe(true)

        await writeFile(release, "release\n")
        expect(await admitted.exited).toBe(0)
        expect(await holder.exited).toBe(0)
        expect(await Bun.file(lock).exists()).toBe(false)
        expect(await Bun.file(closing).exists()).toBe(false)
      } finally {
        await writeFile(release, "release\n").catch(() => undefined)
        holder.stdin.end()
        holder.kill("SIGKILL")
        admitted?.kill()
        await admitted?.exited.catch(() => undefined)
        await holder.exited.catch(() => undefined)
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  let capturedGc: Promise<string> | undefined
  const gcScript = (): Promise<string> =>
    (capturedGc ??= captureProvisionScripts().then((fake) => {
      const gc = fake.calls.find((argv) => argv[3] === "tend-gc")?.[2]
      if (gc === undefined) throw new Error("The deploy handed over no GC script.")
      return gc
    }))

  const runArtifactGc = async (unreferenced: 2 | 3) => {
    const script = await gcScript()
    const uid = String(process.getuid?.() ?? 0)
    const root = await mkdtemp(join(tmpdir(), "tend-live-artifact-gc-"))
    const artifacts = join(root, "artifacts")
    const active = join(root, "active")
    const createGeneration = async (
      kind: "bun" | "daemon",
      digestCharacter: string,
      activeName?: "runtime" | "daemon.mjs",
    ) => {
      const version = kind === "bun" ? "1.3.5" : "0.1.7"
      const fileName = kind === "bun" ? "runtime" : "daemon.mjs"
      const directory = join(
        artifacts,
        `${kind}-${version}-${digestCharacter.repeat(64)}`,
      )
      await mkdir(directory, { mode: 0o700 })
      const file = join(directory, fileName)
      await writeFile(file, digestCharacter, {
        mode: kind === "bun" ? 0o700 : 0o600,
      })
      if (activeName !== undefined) {
        await link(file, join(active, activeName))
      }
    }
    const identity = async (path: string) => {
      const standing = await stat(path)
      return { dev: standing.dev, ino: standing.ino }
    }
    try {
      await mkdir(artifacts, { mode: 0o700 })
      await mkdir(active, { mode: 0o700 })
      await writeFile(join(root, "provision.gate"), "", { mode: 0o600 })
      await createGeneration("bun", "a", "runtime")
      await createGeneration("daemon", "1", "daemon.mjs")
      for (const character of ["b", "c", "d"].slice(0, unreferenced)) {
        await createGeneration("bun", character)
      }
      for (const character of ["2", "3", "4"].slice(0, unreferenced)) {
        await createGeneration("daemon", character)
      }
      const before = (await readdir(artifacts)).sort()
      const activeBefore = [await identity(join(active, "runtime")), await identity(join(active, "daemon.mjs"))]

      const executed = Bun.spawnSync(
        ["/bin/sh", "-c", script, "tend-live-artifact-gc", root, uid, active],
        { stdout: "pipe", stderr: "pipe" },
      )

      return {
        exitCode: executed.exitCode,
        before,
        remaining: (await readdir(artifacts)).sort(),
        activeBefore,
        activeAfter: [await identity(join(active, "runtime")), await identity(join(active, "daemon.mjs"))],
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  const generationsOf = (names: readonly string[]) => ({
    bun: names.filter((name) => name.startsWith("bun-")).length,
    daemon: names.filter((name) => name.startsWith("daemon-")).length,
  })

  test.skipIf(process.platform !== "linux")(
    "artifact GC is inert at its boundary: the active pair and two older generations of each kind all stay",
    async () => {
      const run = await runArtifactGc(2)
      expect(run.exitCode).toBe(0)
      expect(run.remaining).toEqual(run.before)
      expect(generationsOf(run.remaining)).toEqual({ bun: 3, daemon: 3 })
      expect(run.activeAfter).toEqual(run.activeBefore)
    },
  )

  test.skipIf(process.platform !== "linux")(
    "artifact GC prunes past its boundary to three generations of each kind and preserves the active hard links",
    async () => {
      const run = await runArtifactGc(3)
      expect(run.exitCode).toBe(0)
      expect(generationsOf(run.before)).toEqual({ bun: 4, daemon: 4 })
      expect(generationsOf(run.remaining)).toEqual({ bun: 3, daemon: 3 })
      expect(run.activeAfter).toEqual(run.activeBefore)
    },
  )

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
              artifactHealth(),
            )
          : answer(7)
      }
      if (argv[0] === "test") return answer(1)
      if (argv[3] === "tend-artifact-state") return answer(2)
      if (argv[3] === "tend-start") started = true
      return answer(0)
    })

    await provisionerFor(fake.connection).deploy()

    const recover = fake.calls.find((argv) => argv[3] === "tend-recover")
    const recoveryCheck = fake.calls.find(
      (argv) => argv[3] === "tend-recovery-mutation-check",
    )
    const artifact = fake.calls.findIndex(
      (argv) => argv[3] === "tend-artifact-state",
    )
    expect(recover).toBeDefined()
    expect(fake.calls.indexOf(recover!)).toBeLessThan(artifact)
    expect(recover?.[2]).toContain("active.incoming-")
    expect(recover?.[2]).toContain("active.previous-")
    expect(recover?.[2]).toContain("active.incoming-*|active.previous-*)")
    expect(recover?.[2]).toContain(
      "grep -q '^active\\.\\(incoming\\|previous\\)-[0-9a-f]\\{16\\}$'",
    )
    expect(recover?.[2]).not.toContain(
      `-maxdepth 1 -type d \\( -name 'active.incoming-*'`,
    )
    expect(recover?.[2]).not.toContain(`-maxdepth 1 -type d -printf '%f\\n'`)
    expect(recover?.[2]).not.toContain(
      `-maxdepth 1 -type f -name 'provision.owner-*'`,
    )
    expect(recover?.[2]).toContain("bun-[0-9A-Za-z._+-]")
    expect(recover?.[2]).toContain("daemon-[0-9A-Za-z._+-]")
    expect(recover?.[2]).toContain("bun-*|daemon-*)")
    expect(recover?.[2]).toContain("provision.owner-")
    expect(recover?.[2]).toContain("provision.owner-*)")
    expect(recover?.[2]).toContain("provision.closing-")
    expect(recover?.[2]).toContain("provision.closing-*)")
    expect(recoveryCheck?.[2]).toContain("provision.closing-*")
    expect(
      recover?.[2].match(
        /grep -Eq '\^\[1-9\]\[0-9\]\{0,9\}\$'/g,
      ),
    ).toHaveLength(4)
    expect(recover?.[2]).toContain(
      "grep -q '^provision\\.owner-[0-9a-f]\\{32\\}$'",
    )
    const inspectLock = fake.calls.find(
      (argv) => argv[3] === "tend-lock-inspect",
    )
    expect(inspectLock?.[2]).toContain(`[ "$(stat -c %s "$lock")" -le 128 ]`)
    const manifestWrite = fake.calls.find(
      (argv) => argv[3] === "tend-active-manifest-write",
    )
    const manifestPublish = fake.calls.find(
      (argv) => argv[3] === "tend-active-manifest-publish",
    )
    const promote = fake.calls.find(
      (argv) => argv[3] === "tend-active-promote",
    )
    expect(manifestWrite?.[2]).toContain("manifest.incoming")
    expect(manifestWrite?.[2]).toContain("sync -f")
    expect(manifestPublish?.[2]).toContain("mv -T")
    const canonicalManifest = artifactManifestBytes(
      manifestWrite?.[6] ?? "",
      manifestWrite?.[7] ?? "",
    )
    expect(promote?.[2]).toContain(
      `[ "$(stat -c %s "$stage/manifest")" = ${canonicalManifest.byteLength} ]`,
    )
    expect(promote?.[2]).toContain(
      '[ "$(cat "$stage/manifest")" = "runtime $runtime\ndaemon $bundle" ]',
    )
    const manifestStage = await mkdtemp(join(tmpdir(), "tend-manifest-writer-"))
    try {
      const printfCommand = manifestWrite?.[2].match(
        /printf 'runtime %s\ndaemon %s\n' "\$3" "\$4" > "\$stage\/manifest[.]incoming"/,
      )?.[0]
      expect(printfCommand).toBeDefined()
      const written = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          `stage=$1\n${printfCommand}`,
          "tend-manifest-writer-proof",
          manifestStage,
          String(process.getuid?.() ?? 0),
          manifestWrite?.[6] ?? "",
          manifestWrite?.[7] ?? "",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )
      expect(written.exitCode).toBe(0)
      expect(
        new Uint8Array(await readFile(join(manifestStage, "manifest.incoming"))),
      ).toEqual(canonicalManifest)
    } finally {
      await rm(manifestStage, { recursive: true, force: true })
    }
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
    expect(gc?.[2]).toContain('[ "$(stat -c %s "$file")" -le "$maximum" ]')
    expect(gc?.[2]).toContain(`[ -e "$dir" ] || [ -L "$dir" ] || continue`)

    const cleanPrevious = fake.calls.find(
      (argv) => argv[3] === "tend-active-clean-previous",
    )
    expect(cleanPrevious).toBeDefined()
    expect(cleanPrevious?.[2]).toMatch(
      /rmdir -- "\$previous"\s+sync -f "\$\(dirname "\$previous"\)"/,
    )
  })
})
