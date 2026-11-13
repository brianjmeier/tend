import { describe, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmod,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { dirname, join } from "node:path"

import { RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE } from "./provision-gate-seal"

import {
  createRemoteUserServicePlan,
  createRemoteUserServicePlanAtRung,
  identifyInstalledUnit,
  remoteUserServiceUnitIdentity,
  UNIT_LADDER,
  proveRemoteUserServiceRestartBackoff,
  proveRemoteUserService,
  proveRemoteUserServiceDuringUnitUpgrade,
  proveRemoteUserServiceQuiescent,
  proveRemoteUserServicePrerequisites,
  RemoteUserServicePrerequisiteFailure,
  RemoteUserServiceProofFailure,
  remoteUserServiceInstallCommand,
} from "./remote-user-service"
import {
  daemonReservations,
  dropInNameOf,
  isOwnReservationDropIn,
  reserveDaemonService,
  SET_PROPERTY_HEADER,
  type DaemonReserve,
  type Reservation,
} from "./daemon-reservations"
import { DAEMON_CPU_WEIGHT, DAEMON_MEMORY_MIN_BYTES } from "./session-memory"
import type { SshCommandResult } from "./machine-ssh"
import { emptyStateDocument } from "../state/state-document"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const NEW_UNIT = { replacing: "nothing", reloadManager: false } as const

const installedUnitAnswer = (plan: ReturnType<typeof createRemoteUserServicePlan>): string => {
  const identity = remoteUserServiceUnitIdentity(plan)
  return `${identity.digest} ${identity.bytes}\n`
}

const run = async (
  argv: readonly string[],
  stdin: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
  const inputDirectory = await temporary.create("tend-service-stdin-")
  const inputPath = join(inputDirectory, "unit")
  try {
    await writeFile(inputPath, stdin)
    const child = spawnSync(
      "sh",
      [
        "-c",
        'input=$1; shift; exec "$@" < "$input"',
        "tend-service-test-input",
        inputPath,
        ...argv,
      ],
      { encoding: "utf8", env },
    )
    if (child.error !== undefined) throw child.error
    return {
      exitCode: child.status ?? 1,
      stdout: child.stdout,
      stderr: child.stderr,
    }
  } finally {
    await rm(inputDirectory, { recursive: true, force: true })
  }
}

const seedMigrationAuthority = async (
  plan: ReturnType<typeof createRemoteUserServicePlan>,
): Promise<void> => {
  await mkdir(plan.daemon.root, { recursive: true, mode: 0o700 })
  await chmod(plan.daemon.root, 0o700)
  await mkdir(plan.daemon.stateDirectory, { mode: 0o700 })
  await chmod(plan.daemon.stateDirectory, 0o700)
  await writeFile(
    plan.service.migrationMarker.path,
    plan.service.migrationMarker.text,
    { mode: 0o600 },
  )
  await writeFile(
    plan.service.stateDocumentPath,
    `${JSON.stringify(emptyStateDocument(), null, 2)}\n`,
    { mode: 0o600 },
  )
  await writeFile(
    plan.service.migrationReceipt.path,
    plan.service.migrationReceipt.text,
    { mode: 0o600 },
  )
}

const serviceProofSnapshot = (
  plan: ReturnType<typeof createRemoteUserServicePlan>,
  overrides: Readonly<Record<string, string>> = {},
): string =>
  Object.entries({
    UnitFileState: "enabled",
    LoadState: "loaded",
    FragmentPath: plan.service.unitPath,
    DropInPaths: "",
    NeedDaemonReload: "no",
    ActiveState: "active",
    SubState: "running",
    MainPID: "4242",
    ...overrides,
  })
    .map(([key, value]) => `${key}=${value}\n`)
    .join("")

describe("remote systemd-user service plan", () => {
  test("keeps the shared daemon running when a descendant is OOM-killed", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect(plan.service.unitText).toContain("\nOOMPolicy=continue\n")
    expect(plan.service.unitText).toContain("\nRestart=always\n")
  })

  test.each([
    ["before-oom-containment-v1", "7349da1b2cd527b40bd92aa80b4cb420a77ffac9b2851de30dea4181489beb8c"],
    ["before-station-rename-v1", "1a0e4058b9a72250f987fcbe6a50d90b0beadbaf558ecaf91dfa86f3166ba0a0"],
    ["current", "e380705eb64461bcff2f708ca5a8b4bbfa1a2ba57dcb51af3715c65b9ee0b878"],
  ] as const)("the %s rung renders, byte for byte, the unit it shipped", (name, digest) => {
    const plan = createRemoteUserServicePlanAtRung(
      { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" },
      name,
    )

    expect(createHash("sha256").update(plan.service.unitText).digest("hex")).toBe(digest)
  })

  test("only the current rung launches with the station spelling", () => {
    const account = { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" }
    const state = "/home/brian/.local/share/dev.michiadas.tend/state"

    expect(createRemoteUserServicePlan(account).daemon.process.argv).toContain("--stations-directory")
    expect(createRemoteUserServicePlan(account).service.unitText).toContain(`"--stations-directory" "${state}/hosted-stations"`)
    for (const name of ["before-oom-containment-v1", "before-station-rename-v1"] as const) {
      const plan = createRemoteUserServicePlanAtRung(account, name)
      expect(plan.service.unitText).toContain(`"--contexts-directory" "${state}/contexts"`)
      expect(plan.daemon.process.argv).not.toContain("--stations-directory")
    }
    expect(UNIT_LADDER.map((rung) => [rung.name, rung.launchFloor])).toEqual([
      ["before-oom-containment-v1", "0.1.0"],
      ["before-station-rename-v1", "0.1.0"],
      ["current", "0.0.1-alpha.59"],
    ])
  })

  test("systemd signals only the daemon; the daemon's drain owns its children", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect(plan.service.unitText).toContain("\nKillMode=process\n")
    expect(plan.service.unitText).toContain("\nTimeoutStopSec=15s\n")
  })

  test("one persistent daemon identity renders one exact restartable user unit", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect(plan.daemon.root).toBe(
      "/home/brian/.local/share/dev.michiadas.tend",
    )
    expect(plan.daemon.socket.path).toBe(
      "/tmp/tend-daemon-1000/tend.sock",
    )
    expect(plan.service).toEqual({
      unitName: "dev.michiadas.tend.daemon.service",
      unitDirectory: "/home/brian/.config/systemd/user",
      unitPath:
        "/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
      unitText: plan.service.unitText,
      runtimePreparation: [
        "/bin/sh",
        "-c",
        'set -eu; runtime=$1; uid=$2; if [ ! -e "$runtime" ] && [ ! -L "$runtime" ]; then umask 077; mkdir -- "$runtime"; fi; [ -d "$runtime" ]; [ ! -L "$runtime" ]; [ "$(stat -c %u "$runtime")" = "$uid" ]; [ "$(stat -c %a "$runtime")" = 700 ]',
        "tend-user-service-runtime",
        "/tmp/tend-daemon-1000",
        "1000",
      ],
      legacyFencePreparation: [
        "/bin/sh",
        "-c",
        RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
        "tend-user-service-retired-fence",
        "/tmp/tend-daemon-1000",
        "/tmp/tend-daemon-1000/provision.lock",
        "/tmp/tend-daemon-1000/provision.gate",
        "1000",
      ],
      stateDocumentPath:
        "/home/brian/.local/share/dev.michiadas.tend/state/state-document.json",
      migrationMarker: {
        path: "/home/brian/.local/share/dev.michiadas.tend/state/.tend-state-migration-v1.json",
        text: `${JSON.stringify(
          {
            version: 1,
            uid: "1000",
            source: "/tmp/tend-daemon-1000",
            state: "/home/brian/.local/share/dev.michiadas.tend/state",
          },
          null,
          2,
        )}\n`,
      },
      migrationReceipt: {
        path: "/home/brian/.local/share/dev.michiadas.tend/state-migration-v1.receipt",
        text: `tend-remote-state-migration-v1
uid 1000
state /home/brian/.local/share/dev.michiadas.tend/state
`,
        validation: plan.service.migrationReceipt.validation,
      },
    })
  })

  test.skipIf(
    process.platform !== "linux" || Bun.which("systemd-analyze") === null,
  )(
    "systemd accepts the rendered lock-first reconstruction unit",
    async () => {
      const root = await temporary.create("tend-systemd-unit-")
      const unitDirectory = join(root, "units")
      const generatorDirectory = join(root, "generators")
      const homeDirectory = join(root, "home")
      const configDirectory = join(root, "config")
      const dataDirectory = join(root, "data")
      const runtimeDirectory = join(root, "runtime")
      const unitPath = join(
        unitDirectory,
        "dev.michiadas.tend.daemon.service",
      )
      const fixtureText =
        "[Unit]\nDescription=Verification fixture\nDefaultDependencies=no\n"
      const verify = (subject: string): { exitCode: number; stderr: string } => {
        const verified = spawnSync(
          "systemd-analyze",
          ["--user", "--generators=no", "--man=no", "verify", subject],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              HOME: homeDirectory,
              XDG_CONFIG_HOME: configDirectory,
              XDG_DATA_HOME: dataDirectory,
              XDG_RUNTIME_DIR: runtimeDirectory,
              SYSTEMD_UNIT_PATH: unitDirectory,
              SYSTEMD_GENERATOR_PATH: generatorDirectory,
              SYSTEMD_ENVIRONMENT_GENERATOR_PATH: generatorDirectory,
            },
          },
        )
        if (verified.error !== undefined) throw verified.error
        return { exitCode: verified.status ?? 1, stderr: verified.stderr }
      }

      try {
        const plan = createRemoteUserServicePlan({
          remoteUid: String(process.getuid?.() ?? 0),
          remoteHome: "/home/tend-test",
          machineId: "tend-test@dev.internal",
        })
        for (const directory of [
          unitDirectory,
          generatorDirectory,
          homeDirectory,
          configDirectory,
          dataDirectory,
          runtimeDirectory,
        ]) {
          await mkdir(directory, { mode: 0o700 })
          await chmod(directory, 0o700)
        }
        await writeFile(join(unitDirectory, "basic.target"), fixtureText, {
          mode: 0o600,
        })
        await writeFile(join(unitDirectory, "shutdown.target"), fixtureText, {
          mode: 0o600,
        })
        await writeFile(unitPath, plan.service.unitText, { mode: 0o600 })

        expect(verify(unitPath)).toEqual({ exitCode: 0, stderr: "" })
        expect(await readFile(unitPath, "utf8")).toBe(plan.service.unitText)

        const unknownOptionPath = join(
          unitDirectory,
          "tend-invalid-option.service",
        )
        await writeFile(
          unknownOptionPath,
          plan.service.unitText.replace(
            "[Service]\n",
            "[Service]\nTendInvalidVerificationOption=yes\n",
          ),
          { mode: 0o600 },
        )
        expect(verify(unknownOptionPath).stderr).toContain(
          "TendInvalidVerificationOption",
        )

        const missingExecutablePath = join(
          unitDirectory,
          "tend-missing-executable.service",
        )
        await writeFile(
          missingExecutablePath,
          plan.service.unitText.replace(
            /^ExecStart=.*$/m,
            `ExecStart=${join(root, "missing-executable")}`,
          ),
          { mode: 0o600 },
        )
        const missingExecutable = verify(missingExecutablePath)
        expect(missingExecutable.exitCode).not.toBe(0)
        expect(missingExecutable.stderr).toContain("missing-executable")
        expect(await readFile(unitPath, "utf8")).toBe(plan.service.unitText)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  test("lifecycle commands address only the exact user manager and unit", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })

    expect(plan.preflight).toEqual({
      linger: [
        "loginctl",
        "show-user",
        "1000",
        "--property=Linger",
        "--value",
      ],
      manager: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show-environment",
      ],
      unit: plan.preflight.unit,
    })
    expect(plan.preflight.unit).toEqual([
      "/bin/sh",
      "-c",
      expect.stringContaining('digest=$(file_digest "$unit")'),
      "tend-user-service-unit-proof",
      "/srv/tend-user",
      "/srv/tend-user/.config/systemd/user",
      "/srv/tend-user/.config/systemd/user/dev.michiadas.tend.daemon.service",
      "1000",
    ])
    expect(plan.lifecycle).toEqual({
      daemonReload: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "daemon-reload",
      ],
      enable: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "enable",
        "/srv/tend-user/.config/systemd/user/dev.michiadas.tend.daemon.service",
      ],
      proof: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "show",
        "dev.michiadas.tend.daemon.service",
        "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
      ],
      start: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "start",
        "dev.michiadas.tend.daemon.service",
      ],
      restart: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "restart",
        "dev.michiadas.tend.daemon.service",
      ],
      stop: [
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        "systemctl",
        "--user",
        "--no-ask-password",
        "stop",
        "dev.michiadas.tend.daemon.service",
      ],
    })
  })

  test("persistent prerequisites prove linger, manager, then exact unit bytes", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const calls: Array<readonly string[]> = []

    await expect(
      proveRemoteUserServicePrerequisites(plan, async (argv) => {
        calls.push([...argv])
        if (argv === plan.preflight.linger) {
          return { exitCode: 0, stdout: "yes\n", stderr: "" }
        }
        if (argv === plan.preflight.unit) {
          return { exitCode: 0, stdout: installedUnitAnswer(plan), stderr: "" }
        }
        return {
          exitCode: 0,
          stdout: "ignored manager output",
          stderr: "",
        }
      }),
    ).resolves.toBeUndefined()
    expect(calls).toEqual([
      plan.preflight.linger,
      plan.preflight.manager,
      plan.preflight.unit,
    ])
  })

  const answeringUnit = (unitAnswer: string) =>
    async (argv: readonly string[]) => {
      if (argv[0] === "loginctl") return { exitCode: 0, stdout: "yes\n", stderr: "" }
      if (argv[3] === "tend-user-service-unit-proof") {
        return { exitCode: 0, stdout: unitAnswer, stderr: "" }
      }
      return { exitCode: 0, stdout: "", stderr: "" }
    }

  test.each(UNIT_LADDER.map((rung) => rung.name))(
    "an installed %s unit is recognised as its rung",
    async (name) => {
      const account = { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" }
      const installed = createRemoteUserServicePlanAtRung(account, name)

      const recognised = await identifyInstalledUnit(
        createRemoteUserServicePlan(account),
        answeringUnit(installedUnitAnswer(installed)),
      )

      expect(recognised.rung).toBe(name)
      expect(recognised.daemon.process.argv).toEqual(installed.daemon.process.argv)
    },
  )

  test("a unit no rung renders is refused by its digest", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })
    const foreign = `${"e".repeat(64)} ${Buffer.byteLength(plan.service.unitText)}\n`

    const refusal = await identifyInstalledUnit(plan, answeringUnit(foreign)).then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(refusal).toBeInstanceOf(RemoteUserServicePrerequisiteFailure)
    expect((refusal as RemoteUserServicePrerequisiteFailure).check).toBe("unit")
    expect((refusal as RemoteUserServicePrerequisiteFailure).refusal).toEqual({
      check: "unit",
      unit: "unknown",
      digest: "e".repeat(64),
    })
    expect((refusal as Error).message).toContain(`unknown unit ${"e".repeat(64)}`)
  })

  test("a plan's prerequisites refuse an older rung by name", async () => {
    const account = { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" }
    const older = createRemoteUserServicePlanAtRung(account, "before-station-rename-v1")

    await expect(
      proveRemoteUserServicePrerequisites(
        createRemoteUserServicePlan(account),
        answeringUnit(installedUnitAnswer(older)),
      ),
    ).rejects.toThrow("the installed user unit is before-station-rename-v1, not current")
  })

  test.each([
    ["linger", [{ exitCode: 0, stdout: "no\n", stderr: "" }], 1],
    [
      "manager",
      [
        { exitCode: 0, stdout: "yes\n", stderr: "" },
        { exitCode: 1, stdout: "", stderr: "" },
      ],
      2,
    ],
    [
      "unit",
      [
        { exitCode: 0, stdout: "yes\n", stderr: "" },
        { exitCode: 0, stdout: "", stderr: "" },
        { exitCode: 1, stdout: "", stderr: "" },
      ],
      3,
    ],
  ] as const)(
    "persistent prerequisites fail closed at %s",
    async (_label, answers, expectedCalls) => {
      const plan = createRemoteUserServicePlan({
        remoteUid: "1000",
        remoteHome: "/srv/tend-user",
        machineId: "brian@dev.internal",
      })
      let calls = 0

      await expect(
        proveRemoteUserServicePrerequisites(plan, async () =>
          answers[calls++] ?? { exitCode: 0, stdout: "", stderr: "" },
        ),
      ).rejects.toThrow("remote user service prerequisites were refused")
      expect(calls).toBe(expectedCalls)
    },
  )

  test.each([
    ["linger", 0],
    ["manager", 1],
    ["unit", 2],
  ] as const)(
    "persistent prerequisite cancellation at %s stays recognizable",
    async (_label, failureIndex) => {
      const plan = createRemoteUserServicePlan({
        remoteUid: "1000",
        remoteHome: "/srv/tend-user",
        machineId: "brian@dev.internal",
      })
      const expected = [
        plan.preflight.linger,
        plan.preflight.manager,
        plan.preflight.unit,
      ]
      const calls: Array<readonly string[]> = []
      const cancellation = new Error(`cancelled ${_label}`)

      await expect(
        proveRemoteUserServicePrerequisites(plan, async (argv) => {
          calls.push(argv)
          if (calls.length === failureIndex + 1) throw cancellation
          return calls.length === 1
            ? { exitCode: 0, stdout: "yes\n", stderr: "" }
            : { exitCode: 0, stdout: "", stderr: "" }
        }),
      ).rejects.toBe(cancellation)
      expect(calls).toEqual(expected.slice(0, failureIndex + 1))
    },
  )

  test("unit prerequisite proves real bytes and private filesystem custody", async () => {
    const remoteHome = await temporary.create("tend-service-proof-")
    const remoteUid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const configDirectory = join(remoteHome, ".config")
    const systemdDirectory = join(configDirectory, "systemd")
    const secondLink = join(remoteHome, "unit-second-link")
    const symlinkTarget = join(remoteHome, "unit-target")
    const foreignUnitDirectory = join(remoteHome, "foreign-user")

    try {
      await mkdir(plan.service.unitDirectory, { recursive: true, mode: 0o700 })
      await writeFile(plan.service.unitPath, plan.service.unitText, {
        mode: 0o600,
      })
      await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
        exitCode: 0,
      })

      for (const directory of [
        remoteHome,
        configDirectory,
        systemdDirectory,
        plan.service.unitDirectory,
      ]) {
        const originalMode = (await stat(directory)).mode & 0o777
        await chmod(directory, originalMode | 0o022)
        await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
          exitCode: 1,
        })
        await chmod(directory, originalMode)
      }

      await chmod(plan.service.unitPath, 0o644)
      await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await chmod(plan.service.unitPath, 0o600)

      const changedUnitText = plan.service.unitText.replace(
        "Description=Tend remote daemon",
        "Description=Fend remote daemon",
      )
      expect(changedUnitText).not.toBe(plan.service.unitText)
      expect(Buffer.byteLength(changedUnitText)).toBe(
        Buffer.byteLength(plan.service.unitText),
      )
      await writeFile(plan.service.unitPath, changedUnitText)
      const changedDigest = createHash("sha256").update(changedUnitText).digest("hex")
      await expect(run(plan.preflight.unit, "")).resolves.toEqual({
        exitCode: 0,
        stdout: `${changedDigest} ${Buffer.byteLength(changedUnitText)}\n`,
        stderr: "",
      })
      await expect(
        identifyInstalledUnit(plan, async (argv) => {
          if (argv[0] === "loginctl") return { exitCode: 0, stdout: "yes\n", stderr: "" }
          if (argv === plan.preflight.unit) return run(argv, "")
          return { exitCode: 0, stdout: "", stderr: "" }
        }),
      ).rejects.toThrow(`unknown unit ${changedDigest}`)
      await writeFile(plan.service.unitPath, plan.service.unitText, {
        mode: 0o600,
      })

      await link(plan.service.unitPath, secondLink)
      await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await rm(secondLink)

      await writeFile(symlinkTarget, plan.service.unitText, { mode: 0o600 })
      await rm(plan.service.unitPath)
      await symlink(symlinkTarget, plan.service.unitPath)
      await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
        exitCode: 1,
      })

      await rm(plan.service.unitDirectory, { recursive: true })
      await mkdir(foreignUnitDirectory, { mode: 0o700 })
      await writeFile(
        join(foreignUnitDirectory, plan.service.unitName),
        plan.service.unitText,
        { mode: 0o600 },
      )
      await symlink(foreignUnitDirectory, plan.service.unitDirectory)
      await expect(run(plan.preflight.unit, "")).resolves.toMatchObject({
        exitCode: 1,
      })
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("service proof accepts one coherent loaded running exact-unit snapshot", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const calls: Array<readonly string[]> = []
    const snapshot = serviceProofSnapshot(plan)

    await expect(
      proveRemoteUserService(plan, async (argv) => {
        calls.push([...argv])
        return {
          exitCode: 0,
          stdout: snapshot,
          stderr: "",
        }
      }),
    ).resolves.toEqual({ mainPid: "4242" })
    expect(calls).toEqual([plan.lifecycle.proof])
  })

  test("unit-upgrade proof admits only the exact running unit around daemon-reload", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })

    for (const needDaemonReload of ["yes", "no"] as const) {
      await expect(
        proveRemoteUserServiceDuringUnitUpgrade(plan, async () => ({
          exitCode: 0,
          stdout: serviceProofSnapshot(plan, { NeedDaemonReload: needDaemonReload }),
          stderr: "",
        })),
      ).resolves.toEqual({ mainPid: "4242" })
    }
    await expect(
      proveRemoteUserServiceDuringUnitUpgrade(plan, async () => ({
        exitCode: 0,
        stdout: serviceProofSnapshot(plan, { NeedDaemonReload: "unknown" }),
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  test("quiescent proof accepts only an exact inactive unit with no process", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const snapshot = serviceProofSnapshot(plan, {
      ActiveState: "inactive",
      SubState: "dead",
      MainPID: "0",
    })

    await expect(
      proveRemoteUserServiceQuiescent(plan, async () => ({
        exitCode: 0,
        stdout: snapshot,
        stderr: "",
      })),
    ).resolves.toBeUndefined()
  })

  test("quiescent proof refuses a running process", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })

    await expect(
      proveRemoteUserServiceQuiescent(plan, async () => ({
        exitCode: 0,
        stdout: serviceProofSnapshot(plan),
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  test("restart-backoff proof accepts an exact unit waiting to restart with no process", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const snapshot = serviceProofSnapshot(plan, {
      ActiveState: "activating",
      SubState: "auto-restart",
      MainPID: "0",
    })

    await expect(
      proveRemoteUserServiceRestartBackoff(plan, async () => ({
        exitCode: 0,
        stdout: snapshot,
        stderr: "",
      })),
    ).resolves.toBeUndefined()
    await expect(
      proveRemoteUserServiceQuiescent(plan, async () => ({
        exitCode: 0,
        stdout: snapshot,
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  test("a unit whose daemon exited 1 while systemd stopped it is quiescent, not restarting", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const snapshot = serviceProofSnapshot(plan, {
      ActiveState: "failed",
      SubState: "failed",
      MainPID: "0",
    })

    await expect(
      proveRemoteUserServiceQuiescent(plan, async () => ({
        exitCode: 0,
        stdout: snapshot,
        stderr: "",
      })),
    ).resolves.toBeUndefined()
    await expect(
      proveRemoteUserServiceRestartBackoff(plan, async () => ({
        exitCode: 0,
        stdout: snapshot,
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  test("service proof accepts a complete snapshot independent of property order", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const stdout = `${serviceProofSnapshot(plan)
      .trimEnd()
      .split("\n")
      .reverse()
      .join("\n")}\n`

    await expect(
      proveRemoteUserService(plan, async () => ({
        exitCode: 0,
        stdout,
        stderr: "",
      })),
    ).resolves.toEqual({ mainPid: "4242" })
  })

  test.each([
    ["missing property", (snapshot: string) => snapshot.replace("LoadState=loaded\n", "")],
    ["extra property", (snapshot: string) => `${snapshot}InvocationID=foreign\n`],
    ["duplicate property", (snapshot: string) => `${snapshot}MainPID=4242\n`],
    ["malformed property", (snapshot: string) => `${snapshot}malformed\n`],
  ] as const)("service proof refuses a structurally %s snapshot", async (_label, mutate) => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })

    await expect(
      proveRemoteUserService(plan, async () => ({
        exitCode: 0,
        stdout: mutate(serviceProofSnapshot(plan)),
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  const ownMemoryDropIn = "/run/user/1000/systemd/user.control/dev.michiadas.tend.daemon.service.d/50-MemoryMin.conf"
  const ownMemoryDropInText =
    '# This is a drop-in unit file extension, created via "systemctl set-property"\n# or an equivalent operation. Do not edit.\n[Service]\nMemoryMin=2147483648\n'
  const dropInPlan = () => createRemoteUserServicePlan({
    remoteUid: "1000",
    remoteHome: "/srv/tend-user",
    machineId: "brian@dev.internal",
  })

  test("service proof admits the memory reservation the daemon makes on itself", async () => {
    const plan = dropInPlan()
    const snapshot = serviceProofSnapshot(plan, { DropInPaths: ownMemoryDropIn })

    await expect(proveRemoteUserService(plan, async (argv) => ({
      exitCode: 0,
      stdout: argv[0] === "cat" ? ownMemoryDropInText : snapshot,
      stderr: "",
    }))).resolves.toEqual({ mainPid: expect.any(String) })
  })

  test.each([
    ["changes more than the reservation", `${ownMemoryDropInText}ExecStart=/tmp/other\n`],
    ["has another value shape", ownMemoryDropInText.replace("2147483648", "infinity")],
  ])("service proof refuses a memory drop-in that %s, and says so", async (_label, text) => {
    const plan = dropInPlan()
    const snapshot = serviceProofSnapshot(plan, { DropInPaths: ownMemoryDropIn })

    await expect(proveRemoteUserService(plan, async (argv) => ({
      exitCode: 0,
      stdout: argv[0] === "cat" ? text : snapshot,
      stderr: "",
    }))).rejects.toThrow(`remote user service proof was refused: DropInPaths=${ownMemoryDropIn}`)
  })

  test("service proof refuses the own drop-in beside another, naming what it saw", async () => {
    const plan = dropInPlan()
    const snapshot = serviceProofSnapshot(plan, { DropInPaths: `${ownMemoryDropIn} /tmp/override.conf` })

    await expect(proveRemoteUserService(plan, async (argv) => ({
      exitCode: 0,
      stdout: argv[0] === "cat" ? ownMemoryDropInText : snapshot,
      stderr: "",
    }))).rejects.toThrow("/tmp/override.conf")
  })

  test("a stopped service keeps its runtime reservation and still proves quiescent", async () => {
    const plan = dropInPlan()
    const snapshot = serviceProofSnapshot(plan, {
      DropInPaths: ownMemoryDropIn, ActiveState: "inactive", SubState: "dead", MainPID: "0",
    })

    await expect(proveRemoteUserServiceQuiescent(plan, async (argv) => ({
      exitCode: 0,
      stdout: argv[0] === "cat" ? ownMemoryDropInText : snapshot,
      stderr: "",
    }))).resolves.toBeUndefined()
  })

  test.each([
    ["enablement", "UnitFileState", "disabled"],
    ["load state", "LoadState", "not-found"],
    ["fragment", "FragmentPath", "/tmp/other.service"],
    ["drop-ins", "DropInPaths", "/tmp/override.conf"],
    ["stale manager state", "NeedDaemonReload", "yes"],
    ["active state", "ActiveState", "activating"],
    ["running substate", "SubState", "exited"],
    ["main pid", "MainPID", "0"],
  ] as const)("service proof refuses foreign %s", async (_label, key, wrong) => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const snapshot = serviceProofSnapshot(plan, { [key]: wrong })
    let calls = 0

    await expect(
      proveRemoteUserService(plan, async () => {
        calls += 1
        return { exitCode: 0, stdout: snapshot, stderr: "" }
      }),
    ).rejects.toThrow("remote user service proof was refused")
    expect(calls).toBe(1)
  })

  test.each([
    ["overflow", "4294967296\n"],
    ["exclusive Linux limit", "4194304\n"],
    ["leading zero", "04242\n"],
    ["carriage return", "4242\r\n"],
    ["nul", "4242\0\n"],
    ["missing newline", "4242"],
    ["extra newline", "4242\n\n"],
  ] as const)("service proof refuses malformed MainPID %s", async (_label, pid) => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    const stdout = serviceProofSnapshot(plan).replace(
      "MainPID=4242\n",
      `MainPID=${pid}`,
    )

    await expect(
      proveRemoteUserService(plan, async () => ({
        exitCode: 0,
        stdout,
        stderr: "",
      })),
    ).rejects.toThrow("remote user service proof was refused")
  })

  test("service proof never accepts an exact snapshot from a failed command", async () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/srv/tend-user",
      machineId: "brian@dev.internal",
    })
    let calls = 0
    const stdout = serviceProofSnapshot(plan)

    await expect(
      proveRemoteUserService(plan, async () => {
        calls += 1
        return { exitCode: 1, stdout, stderr: "" }
      }),
    ).rejects.toThrow("remote user service proof was refused")
    expect(calls).toBe(1)
  })

  test("service admission requires one exact persistent authority and durable enablement", () => {
    const plan = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })

    expect(plan.service.migrationReceipt).toMatchObject({
      path: "/home/brian/.local/share/dev.michiadas.tend/state-migration-v1.receipt",
      text: `tend-remote-state-migration-v1
uid 1000
state /home/brian/.local/share/dev.michiadas.tend/state
`,
    })
    expect(plan.service.migrationMarker.path).toBe(
      "/home/brian/.local/share/dev.michiadas.tend/state/.tend-state-migration-v1.json",
    )
    expect(plan.service.stateDocumentPath).toBe(
      "/home/brian/.local/share/dev.michiadas.tend/state/state-document.json",
    )
    const startPre = plan.service.unitText
      .split("\n")
      .filter((line) => line.startsWith("ExecStartPre="))
    expect(plan.service.unitText).not.toContain("ExecCondition=")
    expect(plan.service.unitText).toContain(
      "ConditionPathExists=/home/brian/.local/share/dev.michiadas.tend/state-migration-v1.receipt",
    )
    expect(startPre).toHaveLength(3)
    expect(startPre[0]).toStartWith(
      'ExecStartPre="/bin/sh" "-c" "set -eu; receipt=$$1; state=$$2; marker=$$3; document=$$4; uid=$$5',
    )
    expect(startPre[1]).toStartWith(
      'ExecStartPre="/bin/sh" "-c" "set -eu; runtime=$$1; uid=$$2',
    )
    expect(startPre[2]).toStartWith(
      'ExecStartPre="/bin/sh" "-c" "\\nset -eu\\nset -f\\numask 077\\nroot=$$1',
    )
    expect(plan.service.unitText).toContain('exec \\"$$@\\"')
    expect(plan.service.runtimePreparation[0]).toBe("/bin/sh")
    expect(plan.lifecycle.proof).toEqual([
      "/bin/sh",
      "-lc",
      'exec "$@"',
      "tend-user-command",
      "systemctl",
      "--user",
      "show",
      "dev.michiadas.tend.daemon.service",
      "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
    ])
  })

  test("admission accepts only an exact marker, required private state file, and single-link receipt", async () => {
    const remoteHome = await temporary.create("tend-service-receipt-")
    const uid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid: uid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const receipt = plan.service.migrationReceipt
    const marker = plan.service.migrationMarker
    const stateDocument = plan.service.stateDocumentPath
    const secondLink = join(remoteHome, "receipt-second-link")
    const stateSecondLink = join(remoteHome, "state-second-link")
    const symlinkTarget = join(remoteHome, "receipt-target")

    try {
      await seedMigrationAuthority(plan)
      await expect(run(receipt.validation, "")).resolves.toEqual({
        exitCode: 0,
        stdout: "",
        stderr: "",
      })

      await rm(stateDocument)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await writeFile(
        stateDocument,
        `${JSON.stringify(emptyStateDocument())}\n`,
        { mode: 0o600 },
      )

      await rm(marker.path)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await writeFile(marker.path, marker.text, { mode: 0o600 })

      const corruptMarker = marker.text.replace('"version": 1', '"version": 2')
      expect(Buffer.byteLength(corruptMarker)).toBe(Buffer.byteLength(marker.text))
      await writeFile(marker.path, corruptMarker, { mode: 0o600 })
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await writeFile(marker.path, marker.text, { mode: 0o600 })

      await chmod(stateDocument, 0o644)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await chmod(stateDocument, 0o600)
      await link(stateDocument, stateSecondLink)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await rm(stateSecondLink)

      await chmod(plan.daemon.stateDirectory, 0o755)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await chmod(plan.daemon.stateDirectory, 0o700)

      await rm(receipt.path)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await writeFile(receipt.path, receipt.text, { mode: 0o600 })

      const corruptReceipt = receipt.text.replace(
        "tend-remote-state-migration-v1",
        "xend-remote-state-migration-v1",
      )
      expect(Buffer.byteLength(corruptReceipt)).toBe(
        Buffer.byteLength(receipt.text),
      )
      await writeFile(receipt.path, corruptReceipt, { mode: 0o600 })
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      expect(await readFile(receipt.path, "utf8")).toBe(corruptReceipt)
      await writeFile(receipt.path, receipt.text, { mode: 0o600 })

      await chmod(receipt.path, 0o644)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      await chmod(receipt.path, 0o600)
      await link(receipt.path, secondLink)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })

      await rm(receipt.path)
      await rm(secondLink)
      await writeFile(symlinkTarget, receipt.text, { mode: 0o600 })
      await symlink(symlinkTarget, receipt.path)
      await expect(run(receipt.validation, "")).resolves.toMatchObject({
        exitCode: 1,
      })
      expect(await readFile(symlinkTarget, "utf8")).toBe(receipt.text)
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("unsafe homes are refused and percent in a valid machine id is literal", () => {
    for (const remoteHome of [
      "",
      "relative/home",
      "/home/../root",
      "/home/brian\nother",
      `/home/${"x".repeat(65)}`,
    ]) {
      expect(() =>
        createRemoteUserServicePlan({
          remoteUid: "1000",
          remoteHome,
          machineId: "brian@dev.internal",
        }),
      ).toThrow("The remote user service plan was refused.")
    }

    const scoped = createRemoteUserServicePlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@fe80::1%eth0",
    })
    expect(scoped.service.unitText).toContain(
      '"--machine-id" "brian@fe80::1%%eth0"',
    )
    expect(scoped.daemon.process.argv).toContain("brian@fe80::1%eth0")
  })

  test("installation publishes exact private bytes once and leaves foreign paths inert", async () => {
    const remoteHome = await temporary.create("tend-service-home-")
    const foreignHome = await temporary.create("tend-service-foreign-")
    const linkedHome = await temporary.create("tend-service-linked-")
    const occupiedHome = await temporary.create("tend-service-occupied-")
    const wrongModeHome = await temporary.create("tend-service-mode-")
    const hardLinkedHome = await temporary.create("tend-service-hardlink-")
    const linkedParentHome = await temporary.create("tend-service-parent-")
    const target = join(linkedHome, "foreign-target")
    const uid = String((await stat(remoteHome)).uid)

    try {
      const plan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome,
        machineId: "brian@dev.internal",
      })
      const install = remoteUserServiceInstallCommand(plan, "a".repeat(32), NEW_UNIT)

      await expect(run(install, plan.service.unitText)).resolves.toEqual({
        exitCode: 0,
        stdout: "",
        stderr: "",
      })
      const first = await stat(plan.service.unitPath)
      expect({
        body: await readFile(plan.service.unitPath, "utf8"),
        mode: first.mode & 0o777,
        uid: first.uid,
        nlink: first.nlink,
      }).toEqual({
        body: plan.service.unitText,
        mode: 0o600,
        uid: Number(uid),
        nlink: 1,
      })

      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "b".repeat(32), NEW_UNIT),
          plan.service.unitText,
        ),
      ).resolves.toEqual({ exitCode: 0, stdout: "", stderr: "" })
      expect((await stat(plan.service.unitPath)).ino).toBe(first.ino)

      const foreignPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: foreignHome,
        machineId: "brian@dev.internal",
      })
      await mkdir(foreignPlan.service.unitDirectory, { recursive: true })
      await writeFile(foreignPlan.service.unitPath, "foreign\n", { mode: 0o600 })
      await expect(
        run(
          remoteUserServiceInstallCommand(foreignPlan, "c".repeat(32), NEW_UNIT),
          foreignPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(foreignPlan.service.unitPath, "utf8")).toBe(
        "foreign\n",
      )

      const linkedPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: linkedHome,
        machineId: "brian@dev.internal",
      })
      await mkdir(linkedPlan.service.unitDirectory, { recursive: true })
      await writeFile(target, "target\n", { mode: 0o600 })
      await symlink(target, linkedPlan.service.unitPath)
      await expect(
        run(
          remoteUserServiceInstallCommand(linkedPlan, "d".repeat(32), NEW_UNIT),
          linkedPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(target, "utf8")).toBe("target\n")

      const occupiedPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: occupiedHome,
        machineId: "brian@dev.internal",
      })
      const occupiedToken = "e".repeat(32)
      const occupiedStage = `${occupiedPlan.service.unitPath}.incoming-${occupiedToken}`
      const occupiedTarget = join(occupiedHome, "occupied-target")
      await mkdir(occupiedPlan.service.unitDirectory, { recursive: true })
      await writeFile(occupiedTarget, "occupied\n", { mode: 0o600 })
      await symlink(occupiedTarget, occupiedStage)
      const occupied = await run(
        remoteUserServiceInstallCommand(occupiedPlan, occupiedToken, NEW_UNIT),
        occupiedPlan.service.unitText,
      )
      expect(occupied.exitCode).not.toBe(0)
      expect(occupied.stdout).toBe("")
      expect(occupied.stderr).toContain("failed during stage-create")
      expect((await lstat(occupiedStage)).isSymbolicLink()).toBe(true)
      expect(await readFile(occupiedTarget, "utf8")).toBe("occupied\n")

      const wrongModePlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: wrongModeHome,
        machineId: "brian@dev.internal",
      })
      await mkdir(wrongModePlan.service.unitDirectory, { recursive: true })
      await writeFile(
        wrongModePlan.service.unitPath,
        wrongModePlan.service.unitText,
        { mode: 0o600 },
      )
      await chmod(wrongModePlan.service.unitPath, 0o644)
      await expect(
        run(
          remoteUserServiceInstallCommand(wrongModePlan, "f".repeat(32), NEW_UNIT),
          wrongModePlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect((await stat(wrongModePlan.service.unitPath)).mode & 0o777).toBe(
        0o644,
      )

      const hardLinkedPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: hardLinkedHome,
        machineId: "brian@dev.internal",
      })
      const secondLink = join(hardLinkedHome, "second-link")
      await mkdir(hardLinkedPlan.service.unitDirectory, { recursive: true })
      await writeFile(
        hardLinkedPlan.service.unitPath,
        hardLinkedPlan.service.unitText,
        { mode: 0o600 },
      )
      await link(hardLinkedPlan.service.unitPath, secondLink)
      await expect(
        run(
          remoteUserServiceInstallCommand(hardLinkedPlan, "1".repeat(32), NEW_UNIT),
          hardLinkedPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect((await stat(hardLinkedPlan.service.unitPath)).nlink).toBe(2)
      expect(await readFile(secondLink, "utf8")).toBe(
        hardLinkedPlan.service.unitText,
      )

      const linkedParentPlan = createRemoteUserServicePlan({
        remoteUid: uid,
        remoteHome: linkedParentHome,
        machineId: "brian@dev.internal",
      })
      const configTarget = join(linkedParentHome, "config-target")
      await mkdir(configTarget)
      await symlink(configTarget, join(linkedParentHome, ".config"))
      await expect(
        run(
          remoteUserServiceInstallCommand(linkedParentPlan, "2".repeat(32), NEW_UNIT),
          linkedParentPlan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readdir(configTarget)).toEqual([])
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
      await rm(foreignHome, { recursive: true, force: true })
      await rm(linkedHome, { recursive: true, force: true })
      await rm(occupiedHome, { recursive: true, force: true })
      await rm(wrongModeHome, { recursive: true, force: true })
      await rm(hardLinkedHome, { recursive: true, force: true })
      await rm(linkedParentHome, { recursive: true, force: true })
    }
  })

  test("installation atomically replaces one explicitly named predecessor unit", async () => {
    const remoteHome = await temporary.create("tend-service-upgrade-")
    const uid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid: uid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const predecessor = createRemoteUserServicePlanAtRung(
      {
        remoteUid: uid,
        remoteHome,
        machineId: "brian@dev.internal",
      },
      "before-oom-containment-v1",
    )

    try {
      expect(predecessor.service.unitText).not.toBe(plan.service.unitText)
      await mkdir(plan.service.unitDirectory, { recursive: true, mode: 0o700 })
      await writeFile(plan.service.unitPath, predecessor.service.unitText, {
        mode: 0o600,
      })

      const upgraded = await run(
        remoteUserServiceInstallCommand(plan, "3".repeat(32), {
          replacing: "before-oom-containment-v1",
          reloadManager: false,
        }),
        plan.service.unitText,
      )

      expect(upgraded).toEqual({ exitCode: 0, stdout: "", stderr: "" })
      expect(await readFile(plan.service.unitPath, "utf8")).toBe(
        plan.service.unitText,
      )
      expect((await stat(plan.service.unitPath)).mode & 0o777).toBe(0o600)

      const publishedInode = (await stat(plan.service.unitPath)).ino
      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "4".repeat(32), {
            replacing: "before-oom-containment-v1",
            reloadManager: false,
          }),
          plan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 0 })
      expect((await stat(plan.service.unitPath)).ino).toBe(publishedInode)

      const foreign = predecessor.service.unitText.replace(
        "Description=Tend remote daemon",
        "Description=Fend remote daemon",
      )
      await writeFile(plan.service.unitPath, foreign, { mode: 0o600 })
      const foreignInode = (await stat(plan.service.unitPath)).ino
      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "5".repeat(32), {
            replacing: "before-oom-containment-v1",
            reloadManager: false,
          }),
          plan.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(plan.service.unitPath, "utf8")).toBe(foreign)
      expect((await stat(plan.service.unitPath)).ino).toBe(foreignInode)
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("the same installation moves a unit up the ladder and back down", async () => {
    const remoteHome = await temporary.create("tend-service-ladder-")
    const account = {
      remoteUid: String((await stat(remoteHome)).uid),
      remoteHome,
      machineId: "brian@dev.internal",
    }
    const older = createRemoteUserServicePlanAtRung(account, "before-station-rename-v1")
    const current = createRemoteUserServicePlan(account)

    try {
      await mkdir(current.service.unitDirectory, { recursive: true, mode: 0o700 })
      await writeFile(current.service.unitPath, older.service.unitText, { mode: 0o600 })

      await expect(
        run(
          remoteUserServiceInstallCommand(current, "7".repeat(32), {
            replacing: "before-station-rename-v1",
            reloadManager: false,
          }),
          current.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 0 })
      expect(await readFile(current.service.unitPath, "utf8")).toBe(current.service.unitText)

      await expect(
        run(
          remoteUserServiceInstallCommand(older, "8".repeat(32), {
            replacing: "current",
            reloadManager: false,
          }),
          older.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 0 })
      expect(await readFile(current.service.unitPath, "utf8")).toBe(older.service.unitText)

      await expect(
        run(
          remoteUserServiceInstallCommand(older, "9".repeat(32), {
            replacing: "before-oom-containment-v1",
            reloadManager: false,
          }),
          older.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 0 })
      await writeFile(current.service.unitPath, current.service.unitText, { mode: 0o600 })
      await expect(
        run(
          remoteUserServiceInstallCommand(older, "a".repeat(32), {
            replacing: "before-oom-containment-v1",
            reloadManager: false,
          }),
          older.service.unitText,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(current.service.unitPath, "utf8")).toBe(current.service.unitText)
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("installation cannot report success when staged unit bytes cannot be made durable", async () => {
    const remoteHome = await temporary.create("tend-service-sync-")
    const uid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid: uid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const token = "4".repeat(32)
    const stage = `${plan.service.unitPath}.incoming-${token}`
    const commandDirectory = join(remoteHome, "test-command")
    await mkdir(commandDirectory, { mode: 0o700 })
    await writeFile(
      join(commandDirectory, "sync"),
      '#!/bin/sh\nif [ "$1" = "-f" ]; then exit 1; fi\nexit 0\n',
      { mode: 0o700 },
    )

    try {
      await expect(
        run(
          remoteUserServiceInstallCommand(plan, token, NEW_UNIT),
          plan.service.unitText,
          {
            ...process.env,
            PATH: `${commandDirectory}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          },
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await Bun.file(plan.service.unitPath).exists()).toBe(false)
      expect(await Bun.file(stage).exists()).toBe(false)
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("published or standing exact units still require a durable directory entry", async () => {
    const remoteHome = await temporary.create("tend-service-dir-sync-")
    const uid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid: uid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const commandDirectory = join(remoteHome, "test-command")
    await mkdir(commandDirectory, { mode: 0o700 })
    await writeFile(
      join(commandDirectory, "sync"),
      '#!/bin/sh\nif [ "$2" = "$TEND_SYNC_FAIL_PATH" ]; then exit 1; fi\nexit 0\n',
      { mode: 0o700 },
    )
    const env = {
      ...process.env,
      PATH: `${commandDirectory}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      TEND_SYNC_FAIL_PATH: plan.service.unitDirectory,
    }

    try {
      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "5".repeat(32), NEW_UNIT),
          plan.service.unitText,
          env,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(plan.service.unitPath, "utf8")).toBe(
        plan.service.unitText,
      )

      await expect(
        run(
          remoteUserServiceInstallCommand(plan, "6".repeat(32), NEW_UNIT),
          plan.service.unitText,
          env,
        ),
      ).resolves.toMatchObject({ exitCode: 1 })
      expect(await readFile(plan.service.unitPath, "utf8")).toBe(
        plan.service.unitText,
      )
    } finally {
      await rm(remoteHome, { recursive: true, force: true })
    }
  })

  test("an interrupted install cannot report success or publish authority", async () => {
    const remoteHome = await temporary.create("tend-service-signal-")
    const uid = String((await stat(remoteHome)).uid)
    const plan = createRemoteUserServicePlan({
      remoteUid: uid,
      remoteHome,
      machineId: "brian@dev.internal",
    })
    const token = "3".repeat(32)
    const stage = `${plan.service.unitPath}.incoming-${token}`
    const commandDirectory = join(remoteHome, "test-command")
    await mkdir(commandDirectory, { mode: 0o700 })
    await writeFile(
      join(commandDirectory, "dd"),
      `#!/bin/sh
kill -TERM "$PPID"
exit 143
`,
      { mode: 0o700 },
    )
    const command = remoteUserServiceInstallCommand(plan, token, NEW_UNIT)
    const child = spawn(command[0]!, command.slice(1), {
      stdio: ["pipe", "ignore", "ignore"],
      env: {
        ...process.env,
        PATH: `${commandDirectory}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      },
    })
    const outcomePromise = new Promise<{
      code: number | null
      signal: NodeJS.Signals | null
    }>((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code, signal) => resolve({ code, signal }))
    })

    try {
      child.stdin.end(plan.service.unitText)
      const outcome = await outcomePromise

      expect(outcome.code).not.toBe(0)
      expect(await Bun.file(plan.service.unitPath).exists()).toBe(false)
      expect(await Bun.file(stage).exists()).toBe(false)
    } finally {
      child.kill("SIGKILL")
      await rm(remoteHome, { recursive: true, force: true })
    }
  })
})

describe("the daemon's own runtime reservations", () => {
  const plan = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/srv/tend-user", machineId: "brian@dev.internal" })
  const daemon: DaemonReserve = { memoryBytes: DAEMON_MEMORY_MIN_BYTES, cpuWeight: DAEMON_CPU_WEIGHT }
  const directory = `/run/user/1000/systemd/user.control/${plan.service.unitName}.d/`
  const memoryDropIn = `${directory}50-MemoryMin.conf`
  const cpuDropIn = `${directory}50-CPUWeight.conf`
  const body = (line: string): string => `${SET_PROPERTY_HEADER}[Service]\n${line}\n`
  const answer = (stdout: string, exitCode = 0): SshCommandResult => ({ exitCode, stdout, stderr: "" })

  const fakeSystemd = (options: { readonly loaded?: Readonly<Record<string, string>>; readonly unitFileChanged?: boolean } = {}) => {
    const files = new Map<string, string>(Object.entries(options.loaded ?? {}))
    let loaded = [...files.keys()].sort()
    let unitFileChanged = options.unitFileChanged ?? false
    const reloads: string[] = []
    const onDisk = (): string[] => [...files.keys()].sort((left, right) =>
      left.slice(left.lastIndexOf("/") + 1).localeCompare(right.slice(right.lastIndexOf("/") + 1)))
    const needsReload = (): boolean => unitFileChanged || loaded.join(" ") !== onDisk().join(" ")
    const systemctl = async (argv: readonly string[]) => {
      const [, , verb] = argv
      if (verb === "set-property") {
        expect(argv.slice(0, 5)).toEqual(["systemctl", "--user", "set-property", "--runtime", plan.service.unitName])
        for (const assignment of argv.slice(5)) {
          const property = assignment.slice(0, assignment.indexOf("="))
          const path = `${directory}${dropInNameOf(property)}`
          files.set(path, body(assignment))
          if (!loaded.includes(path)) loaded.push(path)
        }
        return { code: 0, stdout: "", stderr: "" }
      }
      if (verb === "show") return { code: 0, stdout: needsReload() ? "yes\n" : "no\n", stderr: "" }
      if (verb === "daemon-reload") {
        reloads.push("daemon-reload")
        loaded = onDisk()
        unitFileChanged = false
        return { code: 0, stdout: "", stderr: "" }
      }
      throw new Error(`unexpected systemctl ${argv.join(" ")}`)
    }
    const remote = async (argv: readonly string[]): Promise<SshCommandResult> => {
      if (argv[0] === "cat") return files.has(argv[2]!) ? answer(files.get(argv[2]!)!) : answer("", 1)
      return answer(serviceProofSnapshot(plan, { DropInPaths: loaded.join(" "), NeedDaemonReload: needsReload() ? "yes" : "no" }))
    }
    return { systemctl, remote, files, reloads }
  }

  test("the proof admits both drop-ins reserve() writes, with their exact bodies", async () => {
    const snapshot = serviceProofSnapshot(plan, { DropInPaths: `${memoryDropIn} ${cpuDropIn}` })
    const files: Record<string, string> = { [memoryDropIn]: body("MemoryMin=2147483648"), [cpuDropIn]: body("CPUWeight=400") }

    await expect(proveRemoteUserService(plan, async (argv) =>
      argv[0] === "cat" ? answer(files[argv[2]!]!) : answer(snapshot))).resolves.toEqual({ mainPid: "4242" })
  })

  test.each([
    ["a foreign drop-in beside them", `${memoryDropIn} ${cpuDropIn} ${directory}50-ExecStart.conf`, body("CPUWeight=400"), "50-ExecStart.conf"],
    ["50-CPUWeight.conf with another body", `${memoryDropIn} ${cpuDropIn}`, body("CPUWeight=400").replace("CPUWeight=400", "CPUWeight=400\nExecStart=/tmp/other"), "50-CPUWeight.conf"],
    ["50-CPUWeight.conf outside the runtime control directory", `${memoryDropIn} /etc/systemd/user/${plan.service.unitName}.d/50-CPUWeight.conf`, body("CPUWeight=400"), "50-CPUWeight.conf"],
    ["the same drop-in twice", `${cpuDropIn} ${cpuDropIn}`, body("CPUWeight=400"), "50-CPUWeight.conf"],
  ])("the proof refuses %s and names it in plain words", async (_label, dropIns, cpuBody, named) => {
    const snapshot = serviceProofSnapshot(plan, { DropInPaths: dropIns })
    const files: Record<string, string> = { [memoryDropIn]: body("MemoryMin=2147483648"), [cpuDropIn]: cpuBody, [`${directory}50-ExecStart.conf`]: body("ExecStart=/tmp/other") }
    const proving = proveRemoteUserService(plan, async (argv) =>
      argv[0] === "cat" ? answer(files[argv[2]!] ?? "", files[argv[2]!] === undefined ? 1 : 0) : answer(snapshot))

    await expect(proving).rejects.toThrow(`remote user service proof was refused: DropInPaths=${dropIns}`)
    await expect(proving).rejects.toMatchObject({ plainCause: expect.stringContaining(`has settings this build doesn't recognise (${named}`) })
  })

  test("reserve()'s real argv, written the way set-property writes it, passes the proof", async () => {
    const systemd = fakeSystemd()

    await reserveDaemonService(systemd.systemctl, plan.service.unitName, daemon)

    expect([...systemd.files.keys()].sort()).toEqual([cpuDropIn, memoryDropIn])
    expect(systemd.reloads).toEqual([])
    await expect(proveRemoteUserService(plan, systemd.remote)).resolves.toEqual({ mainPid: "4242" })
  })

  test("a property added to the declaration is written and recognised with no change to the proof", async () => {
    const declared: readonly Reservation[] = [...daemonReservations(), { property: "IOWeight", value: () => 200 }]
    const systemd = fakeSystemd()

    await reserveDaemonService(systemd.systemctl, plan.service.unitName, daemon, declared)

    expect(systemd.files.size).toBe(3)
    for (const [path, text] of systemd.files) {
      expect(isOwnReservationDropIn(path.slice(path.lastIndexOf("/") + 1), text, declared)).toBe(true)
    }
    expect(systemd.reloads).toEqual([])
  })

  test("reserve() reloads the manager once when its own set-property left it needing a reload", async () => {
    const systemd = fakeSystemd({ loaded: { [memoryDropIn]: body("MemoryMin=2147483648") } })

    await reserveDaemonService(systemd.systemctl, plan.service.unitName, daemon)

    expect(systemd.reloads).toEqual(["daemon-reload"])
    await expect(proveRemoteUserService(plan, systemd.remote)).resolves.toEqual({ mainPid: "4242" })
  })

  test("reserve() does not reload a manager that already needed one, and the proof still refuses it", async () => {
    const systemd = fakeSystemd({ unitFileChanged: true })

    await reserveDaemonService(systemd.systemctl, plan.service.unitName, daemon)

    expect(systemd.reloads).toEqual([])
    await expect(proveRemoteUserService(plan, systemd.remote)).rejects.toThrow("NeedDaemonReload=yes")
  })

  test("a proof refusal that is not about drop-ins says what state it found", () => {
    expect(new RemoteUserServiceProofFailure("NeedDaemonReload=yes", []).plainCause)
      .toBe("its Tend service is not in the state this build expects (NeedDaemonReload=yes)")
  })
})
